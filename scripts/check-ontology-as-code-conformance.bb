#!/usr/bin/env bb
;; Kotoba S-form Ontology-as-Code (OaC) Conformance Checker (KOTOBA-985).
;;
;; Hosted tooling (Babashka), not a native gate (see native/src/kotoba/lang/ontology_as_code.kotoba
;; for the Amu-checked native validator). Verifies:
;;   L0: Pure Kotoba S-form lexical purity (lang/pure-form.edn), IPLD Data Model
;;       lowering (lang/pure-form.ipldsch), strict DAG-CBOR round-trip, and CIDv1
;;       determinism.
;;   L1: Closed OaC declaration heads, CID-kind separation, cross-module
;;       referential integrity, bounded claim requirements (TCB, residual risk,
;;       forbidden absolute claims, evidence locators), and Action Data != Authority
;;       invariants.
;;
;; Usage (from repository root):
;;   bb scripts/check-ontology-as-code-conformance.bb check

(ns check-ontology-as-code-conformance
  (:require [clojure.edn :as edn]
            [clojure.java.shell :as shell]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]))

(def conf-dir "lang/ontology-as-code-conformance")
(defn conf-path [& xs] (str/join "/" (cons conf-dir xs)))

;; ============================================================================
;; 1. Base32 / CIDv1 / Strict DAG-CBOR (matching check-form-ontology-conformance.bb)
;; ============================================================================

(def b32 "abcdefghijklmnopqrstuvwxyz234567")

(defn base32 [^bytes bs]
  (loop [acc 0 bits 0 [b & more :as all] (seq bs) out (StringBuilder.)]
    (cond
      (>= bits 5) (let [bits' (- bits 5)]
                    (.append out (.charAt b32 (bit-and (bit-shift-right acc bits') 31)))
                    (recur (bit-and acc (dec (bit-shift-left 1 bits'))) bits' all out))
      (seq all) (recur (bit-or (bit-shift-left acc 8) (bit-and b 0xff)) (+ bits 8) more out)
      (pos? bits) (str (.append out (.charAt b32 (bit-and (bit-shift-left acc (- 5 bits)) 31))))
      :else (str out))))

(defn unbase32 [^String s]
  (let [out (ByteArrayOutputStream.)]
    (loop [acc 0 bits 0 [c & more :as all] (seq s)]
      (cond
        (>= bits 8) (let [bits' (- bits 8)]
                      (.write out (int (bit-and (bit-shift-right acc bits') 0xff)))
                      (recur (bit-and acc (dec (bit-shift-left 1 bits'))) bits' all))
        (seq all) (let [v (str/index-of b32 c)]
                    (when-not v (throw (ex-info "bad base32" {:reason :cid/bad-base32 :s s})))
                    (recur (bit-or (bit-shift-left acc 5) v) (+ bits 5) more))
        :else (.toByteArray out)))))

(defn sha256 [^bytes bs] (.digest (MessageDigest/getInstance "SHA-256") bs))
(def dag-cbor-cid-prefix (byte-array [0x01 0x71 0x12 0x20]))

(defn cid-of [^bytes block]
  (str "b" (base32 (byte-array (concat dag-cbor-cid-prefix (sha256 block))))))

(defn valid-cidv1-base32? [s]
  (boolean (and (string? s)
                (>= (count s) 50)
                (re-matches #"b[a-z2-7]+" s))))

(defn cid->bytes [^String cid]
  (when-not (valid-cidv1-base32? cid)
    (throw (ex-info "invalid CIDv1 base32" {:reason :cid/invalid :cid cid})))
  (unbase32 (subs cid 1)))

(defn- head [^ByteArrayOutputStream out major n]
  (let [m (bit-shift-left major 5)]
    (cond
      (< n 24) (.write out (int (+ m n)))
      (< n 0x100) (do (.write out (int (+ m 24))) (.write out (int n)))
      (< n 0x10000) (do (.write out (int (+ m 25)))
                        (doseq [s [8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff)))))
      (< n 0x100000000) (do (.write out (int (+ m 26)))
                            (doseq [s [24 16 8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff)))))
      :else (do (.write out (int (+ m 27)))
                (doseq [s [56 48 40 32 24 16 8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff))))))))

(defn- utf8 ^bytes [^String s] (.getBytes s "UTF-8"))

(defn- key-order [a b]
  (let [ba (utf8 a) bb (utf8 b)]
    (if (not= (alength ba) (alength bb))
      (compare (alength ba) (alength bb))
      (compare (vec (map #(bit-and % 0xff) ba)) (vec (map #(bit-and % 0xff) bb))))))

(defn- link-node? [v] (and (map? v) (= 1 (count v)) (string? (get v "/"))))

(defn- enc [^ByteArrayOutputStream out v]
  (cond
    (nil? v) (.write out 0xf6)
    (true? v) (.write out 0xf5)
    (false? v) (.write out 0xf4)
    (integer? v) (if (neg? v) (head out 1 (- -1 v)) (head out 0 v))
    (bytes? v) (do (head out 2 (alength ^bytes v)) (.write out ^bytes v 0 (alength ^bytes v)))
    (string? v) (let [b (utf8 v)] (head out 3 (alength b)) (.write out b 0 (alength b)))
    (link-node? v) (let [cb (cid->bytes (get v "/"))]
                     (.write out 0xd8) (.write out 42)
                     (head out 2 (inc (alength cb))) (.write out 0) (.write out cb 0 (alength cb)))
    (map? v) (let [ks (keys v)]
               (when-not (every? string? ks)
                 (throw (ex-info "DAG-CBOR map keys must be strings" {:keys ks})))
               (head out 5 (count v))
               (doseq [k (sort key-order ks)] (enc out k) (enc out (get v k))))
    (sequential? v) (do (head out 4 (count v)) (doseq [x v] (enc out x)))
    :else (throw (ex-info "unsupported IPLD value" {:value v :type (type v)}))))

(defn encode-dag-cbor ^bytes [v]
  (let [o (ByteArrayOutputStream.)] (enc o v) (.toByteArray o)))

(defn- unsigned-bytes-cmp [^bytes a ^bytes b]
  (let [na (alength a) nb (alength b) m (min na nb)]
    (loop [i 0]
      (if (= i m)
        (compare na nb)
        (let [va (bit-and (aget a i) 0xff) vb (bit-and (aget b i) 0xff)]
          (if (not= va vb) (compare va vb) (recur (inc i))))))))

(defn form->ipld
  "Lower a parsed pure Kotoba S-form value into the exact lang/pure-form.ipldsch
   IPLD Data Model representation."
  [x]
  (cond
    (nil? x) nil
    (boolean? x) x
    (integer? x) x
    (string? x) x
    (float? x) (let [bits (Double/doubleToRawLongBits (double x))
                     bs (byte-array (for [s [56 48 40 32 24 16 8 0]]
                                      (unchecked-byte (bit-and (unsigned-bit-shift-right bits s) 0xff))))]
                 {"f64" bs})
    (symbol? x) {"sym" (if (namespace x) (str (namespace x) "/" (name x)) (name x))}
    (keyword? x) {"kw" (if (namespace x) (str (namespace x) "/" (name x)) (name x))}
    (list? x) (if (and (= 2 (count x)) (= 'ref (first x)) (string? (second x)) (valid-cidv1-base32? (second x)))
                {"/" (second x)}
                (mapv form->ipld x))
    (vector? x) {"vec" (mapv form->ipld x)}
    (set? x) (let [items (map (fn [el] (let [ir (form->ipld el)] [(encode-dag-cbor ir) ir])) x)]
               {"set" (mapv second (sort (fn [[ba _] [bb _]] (unsigned-bytes-cmp ba bb)) items))})
    (map? x) (let [entries (map (fn [[k v]]
                                  (let [kr (form->ipld k) vr (form->ipld v)]
                                    [(encode-dag-cbor kr) [kr vr]]))
                                x)]
               {"map" (mapv second (sort (fn [[ba _] [bb _]] (unsigned-bytes-cmp ba bb)) entries))})
    :else (throw (ex-info "form outside pure-form.ipldsch" {:reason :oac/non-pure-form-syntax :value x}))))

;; ============================================================================
;; 2. L0 Pure Kotoba S-form Lexical Purity Guard (lang/pure-form.edn)
;; ============================================================================

(def refused-single-chars #{\' \` \~ \@ \^ \\})

(defn scan-pure-form-syntax
  "Scan raw source text BEFORE any EDN reader touches it.
   Rejects every token refused by lang/pure-form.edn:
     #? #( #_ #tag #\" ' ` ~ @ ^ \\
   Only #{ is admitted after # (closed set literal)."
  [^String src]
  (let [n (count src)]
    (loop [i 0 in-str false esc false in-comment false]
      (if (>= i n)
        (if in-str {:error :oac/non-pure-form-syntax :detail "unterminated string"} nil)
        (let [c (.charAt src i)]
          (cond
            in-comment (recur (inc i) false false (not= c \newline))
            in-str (cond
                     esc (recur (inc i) true false false)
                     (= c \\) (recur (inc i) true true false)
                     (= c \") (recur (inc i) false false false)
                     :else (recur (inc i) true false false))
            (= c \;) (recur (inc i) false false true)
            (= c \") (recur (inc i) true false false)
            (contains? refused-single-chars c)
            {:error :oac/non-pure-form-syntax :detail (str "refused token '" c "' at offset " i)}
            (= c \#)
            (let [nxt (when (< (inc i) n) (.charAt src (inc i)))]
              (if (= nxt \{)
                (recur (+ i 2) false false false)
                {:error :oac/non-pure-form-syntax
                 :detail (str "refused dispatch '#" (or nxt "<eof>") "' at offset " i)}))
            :else (recur (inc i) false false false)))))))

(defn read-pure-forms
  "Read all top-level pure S-forms from `src`, failing closed on any L0 syntax
   violation or bare top-level nil."
  [^String src]
  (if-let [err (scan-pure-form-syntax src)]
    {:verdict :reject :reason (:error err) :detail (:detail err)}
    (try
      (let [rdr (PushbackReader. (StringReader. src))]
        (loop [forms []]
          (let [f (edn/read {:eof ::eof
                             :default (fn [tag _]
                                        (throw (ex-info "tagged literal refused"
                                                        {:reason :oac/non-pure-form-syntax :tag tag})))}
                            rdr)]
            (cond
              (= f ::eof) {:verdict :ok :forms forms}
              (nil? f) {:verdict :reject :reason :oac/non-pure-form-syntax
                        :detail "bare top-level nil is refused by lang/pure-form.ipldsch"}
              :else (recur (conj forms f))))))
      (catch Exception e
        {:verdict :reject
         :reason (or (:reason (ex-data e)) :oac/non-pure-form-syntax)
         :detail (.getMessage e)}))))

;; ============================================================================
;; 3. L1 OaC Schema, CID-Kind, Claim Boundary & Authority Checker
;; ============================================================================

(def allowed-decl-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection
     spec-document spec-section decision-record non-goal migration-phase})

(def allowed-adr-statuses
  #{:proposed :accepted :superseded :deprecated :rejected})

(def allowed-index-roles #{:eavt :avet :vaet :aevt})
(def allowed-key-visibilities #{:ordered-plaintext :opaque-unordered})
(def allowed-storage-tiers #{:inline-datom :columnar-arrow :external-fbl})
(def allowed-temporal-modes #{:tx-only :bitemporal})

(defn check-schema-optimization-clauses [id m]
  (let [roles (:index-roles m)
        vis (:key-visibility m)
        tier (:storage-tier m)
        tmode (:temporal-mode m)]
    (cond
      (and (contains? m :index-roles)
           (or (not (set? roles))
               (empty? roles)
               (some #(not (contains? allowed-index-roles %)) roles)))
      {:verdict :reject :reason :oac/invalid-index-role
       :detail (str id " invalid :index-roles " (pr-str roles))}

      (and (contains? m :key-visibility)
           (not (contains? allowed-key-visibilities vis)))
      {:verdict :reject :reason :oac/invalid-key-visibility
       :detail (str id " invalid :key-visibility " (pr-str vis))}

      (and (= vis :opaque-unordered)
           (set? roles)
           (contains? roles :avet))
      {:verdict :reject :reason :oac/opaque-unordered-avet-range-conflict
       :detail (str id " :key-visibility :opaque-unordered forbids ordered :avet in :index-roles")}

      (and (contains? m :storage-tier)
           (not (contains? allowed-storage-tiers tier)))
      {:verdict :reject :reason :oac/invalid-storage-tier
       :detail (str id " invalid :storage-tier " (pr-str tier))}

      (and (contains? m :temporal-mode)
           (not (contains? allowed-temporal-modes tmode)))
      {:verdict :reject :reason :oac/invalid-temporal-mode
       :detail (str id " invalid :temporal-mode " (pr-str tmode))}

      :else nil)))

(defn clause-map
  "Extract keyword-headed clauses `(:key val)` from a list of forms."
  [clauses]
  (reduce (fn [acc item]
            (if (and (list? item) (= 2 (count item)) (keyword? (first item)))
              (assoc acc (first item) (second item))
              acc))
          {} clauses))

(defn split-header-and-decls [body]
  (let [header (take-while #(and (list? %) (keyword? (first %))) body)
        decls (drop-while #(and (list? %) (keyword? (first %))) body)]
    [(clause-map header) (vec decls)]))

(defn cid-form? [x]
  (and (list? x) (= 3 (count x)) (= 'cid (first x)) (keyword? (second x)) (string? (nth x 2))))

(defn check-typed-cid [expected-kind val context]
  (cond
    (not (cid-form? val))
    {:verdict :reject :reason :oac/cid-kind-conflation
     :detail (str context ": expected (cid " expected-kind " \"b...\"), got " (pr-str val))}
    (not= expected-kind (second val))
    {:verdict :reject :reason :oac/cid-kind-conflation
     :detail (str context ": expected CID kind " expected-kind ", got " (second val))}
    (not (valid-cidv1-base32? (nth val 2)))
    {:verdict :reject :reason :oac/cid-kind-conflation
     :detail (str context ": invalid CIDv1 base32 " (nth val 2))}
    :else nil))

(defn check-evidence-locator [loc context]
  (if-not (and (list? loc) (= 'evidence-locator (first loc)))
    {:verdict :reject :reason :oac/invalid-evidence-locator
     :detail (str context ": expected (evidence-locator ...)")}
    (let [m (clause-map (rest loc))
          cid-val (:cid m)
          p (:path m)]
      (cond
        (nil? cid-val)
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": missing :cid")}
        (not (cid-form? cid-val))
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": :cid must be typed (cid :cid/evidence ...)")}
        (not= :cid/evidence (second cid-val))
        {:verdict :reject :reason :oac/cid-kind-conflation :detail (str context ": evidence-locator requires :cid/evidence")}
        (not (valid-cidv1-base32? (nth cid-val 2)))
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": invalid CIDv1")}
        (not (vector? p))
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": missing or non-vector :path")}
        (not-every? #(or (string? %) (and (integer? %) (not (neg? %)))) p)
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": :path segments must be strings or non-negative integers")}
        :else nil))))

(defn collect-declarations [decls]
  (reduce
   (fn [env d]
     (if-not (and (list? d) (symbol? (first d)))
       env
       (let [h (first d) id (second d) m (clause-map (drop 2 d))]
         (case h
           datatype (update env :datatypes assoc id m)
           interface (update env :interfaces assoc id m)
           class (update env :classes assoc id m)
           property (update env :properties assoc id m)
           relation (update env :relations assoc id m)
           qualification-state (update env :qualifications assoc id m)
           forbidden-claim (update env :forbidden-claims assoc id m)
           claim (update env :claims assoc id m)
           instance (update env :instances assoc (nth d 2) (clause-map (drop 3 d)))
           invariant (update env :invariants assoc id m)
           action (update env :actions assoc id m)
           ruleset (update env :rulesets assoc id m)
           projection (update env :projections assoc id m)
           spec-document (update env :spec-documents assoc id m)
           spec-section (update env :spec-sections assoc id m)
           decision-record (update env :decision-records assoc id m)
           non-goal (update env :non-goals assoc id m)
           migration-phase (update env :migration-phases assoc id m)
           env))))
   {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
    :qualifications {} :forbidden-claims {} :claims {} :instances {}
    :invariants {} :actions {} :rulesets {} :projections {}
    :spec-documents {} :spec-sections {} :decision-records {}
    :non-goals {} :migration-phases {}}
   decls))

(defn merge-env [a b]
  (merge-with merge a b))

(declare load-and-validate-module)

(defn load-imports [imports seen]
  (reduce
   (fn [acc imp-path]
     (if (:verdict acc)
       acc
       (if (contains? seen imp-path)
         acc
         (let [res (load-and-validate-module imp-path (conj seen imp-path))]
           (if (= :reject (:verdict res))
             res
             (update acc :env merge-env (:env res)))))))
   {:env {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
          :qualifications {} :forbidden-claims {} :claims {} :instances {}
          :invariants {} :actions {} :rulesets {} :projections {}
          :spec-documents {} :spec-sections {} :decision-records {}
          :non-goals {} :migration-phases {}}}
   imports))

(defn type-known? [env t]
  (or (contains? (:datatypes env) t)
      (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn class-or-iface? [env t]
  (or (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn forbidden-pattern-hit [env text]
  (when (string? text)
    (let [low (str/lower-case text)]
      (some (fn [[fid fm]]
              (when (some #(str/includes? low (str/lower-case %)) (:patterns fm))
                fid))
            (:forbidden-claims env)))))

(defn any-declared-id? [env id]
  (some #(contains? (get env %) id)
        [:datatypes :interfaces :classes :properties :relations
         :qualifications :forbidden-claims :claims :instances
         :invariants :actions :rulesets :projections
         :spec-documents :spec-sections :decision-records
         :non-goals :migration-phases]))

(defn non-empty-str? [x] (and (string? x) (not (str/blank? x))))
(defn non-empty-str-vec? [x] (and (vector? x) (seq x) (every? non-empty-str? x)))
(defn valid-adr-key? [x]
  (and (non-empty-str? x)
       (boolean (re-matches #"^[a-zA-Z0-9._-]+/[a-zA-Z0-9._-]+:[^\s]+$" x))))

(defn validate-decl [env d]
  (cond
    (not (and (list? d) (symbol? (first d))))
    {:verdict :reject :reason :oac/unknown-declaration-head
     :detail (str "expected declaration list with symbol head, got " (pr-str d))}

    (not (contains? allowed-decl-heads (first d)))
    {:verdict :reject :reason :oac/unknown-declaration-head
     :detail (str "unrecognized declaration head: " (first d))}

    :else
    (let [h (first d) id (second d) m (clause-map (drop 2 d))]
      (case h
        class
        (let [bad-ext (first (remove #(contains? (:classes env) %) (:extends m)))
              bad-imp (first (remove #(contains? (:interfaces env) %) (:implements m)))
              id-kind (:identity-kind m)]
          (cond
            bad-ext {:verdict :reject :reason :oac/dangling-reference :detail (str "class " id " extends unknown class " bad-ext)}
            bad-imp {:verdict :reject :reason :oac/dangling-reference :detail (str "class " id " implements unknown interface " bad-imp)}
            (not (type-known? env id-kind)) {:verdict :reject :reason :oac/dangling-reference :detail (str "class " id " unknown identity-kind " id-kind)}
            :else (check-schema-optimization-clauses (str "class " id) m)))

        property
        (cond
          (not (class-or-iface? env (:domain m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "property " id " unknown domain " (:domain m))}
          (not (type-known? env (:range m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "property " id " unknown range " (:range m))}
          :else (check-schema-optimization-clauses (str "property " id) m))

        relation
        (cond
          (not (class-or-iface? env (:domain m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "relation " id " unknown domain " (:domain m))}
          (not (class-or-iface? env (:range m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "relation " id " unknown range " (:range m))}
          :else nil)

        claim
        (let [q (:qualification m)
              tcb (:tcb m)
              risk (:residual-risk m)
              stmt (:statement m)
              head-text (:headline m)
              ev (concat (:evidence m) (:negative-evidence m))
              bad-ev (first (keep #(check-evidence-locator % (str "claim " id)) ev))
              hit (or (forbidden-pattern-hit env stmt) (forbidden-pattern-hit env head-text))]
          (cond
            (not (contains? (:qualifications env) q))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "claim " id " unknown qualification " q)}
            hit
            {:verdict :reject :reason :oac/forbidden-absolute-claim :detail (str "claim " id " matches forbidden claim " hit)}
            (not (and (vector? tcb) (seq tcb) (every? string? tcb)))
            {:verdict :reject :reason :oac/claim-missing-tcb :detail (str "claim " id " requires non-empty :tcb string vector")}
            (not (and (vector? risk) (seq risk) (every? string? risk)))
            {:verdict :reject :reason :oac/claim-missing-residual-risk :detail (str "claim " id " requires non-empty :residual-risk string vector")}
            bad-ev bad-ev
            (and (= :safety-claim (:kind m)) (empty? (:negative-evidence m)))
            {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str "safety claim " id " requires :negative-evidence")}
            :else nil))

        instance
        (let [cls (second d)
              inst-id (nth d 2)
              im (clause-map (drop 3 d))]
          (cond
            (not (contains? (:classes env) cls))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "instance " inst-id " unknown class " cls)}

            (= cls :kotoba/ProgramVersion)
            (or (check-typed-cid :cid/definition-v2 (:definition-cid im) (str "ProgramVersion " inst-id " :definition-cid"))
                (when-let [sb (:source-block-cid im)]
                  (check-typed-cid :cid/source-form sb (str "ProgramVersion " inst-id " :source-block-cid")))
                (first (keep #(check-typed-cid :cid/definition-v2 % (str "ProgramVersion " inst-id " :depends-on-definition-cid"))
                             (:depends-on-definition-cid im))))

            (= cls :kotoba/Review)
            (or (check-evidence-locator (:evidence-locator im) (str "Review " inst-id))
                (check-typed-cid :cid/definition-v2 (:review-scope im) (str "Review " inst-id " :review-scope")))

            :else nil))

        action
        (let [eff (:effect-row m)
              caps (:capabilities m)
              modes (:modes m)
              auth (:authority-source m)
              receipt (:receipt-required m)
              defcid (:implementation-defcid m)
              effectful? (and (set? eff) (seq eff))
              bad-read (first (remove #(class-or-iface? env %) (:reads m)))
              bad-write (first (remove #(class-or-iface? env %) (:writes m)))
              bad-param (first (remove (fn [[_ t]] (type-known? env t)) (:params m)))]
          (cond
            (not (contains? #{:host-grant-intersection :pure-no-authority} auth))
            {:verdict :reject :reason :oac/authority-mint-from-cid
             :detail (str "action " id " illegal :authority-source " auth)}

            (and effectful? (not= auth :host-grant-intersection))
            {:verdict :reject :reason :oac/authority-mint-from-cid
             :detail (str "effectful action " id " requires :authority-source :host-grant-intersection")}

            (and effectful? (not (true? receipt)))
            {:verdict :reject :reason :oac/authority-mint-from-cid
             :detail (str "effectful action " id " requires :receipt-required true")}

            (and effectful? (not (and (set? caps) (seq caps))))
            {:verdict :reject :reason :oac/action-missing-capability
             :detail (str "effectful action " id " requires non-empty :capabilities set")}

            (and (contains? modes :validate-and-execute) (not (contains? modes :validate-only)))
            {:verdict :reject :reason :oac/action-missing-capability
             :detail (str "action " id " supporting :validate-and-execute must also support :validate-only")}

            bad-read {:verdict :reject :reason :oac/dangling-reference :detail (str "action " id " unknown :reads class " bad-read)}
            bad-write {:verdict :reject :reason :oac/dangling-reference :detail (str "action " id " unknown :writes class " bad-write)}
            bad-param {:verdict :reject :reason :oac/dangling-reference :detail (str "action " id " unknown param type " (second bad-param))}
            defcid (check-typed-cid :cid/definition-v2 defcid (str "action " id " :implementation-defcid"))
            :else nil))

        projection
        (let [bad-src (first (remove #(class-or-iface? env %) (:source-classes m)))]
          (cond
            bad-src {:verdict :reject :reason :oac/dangling-reference :detail (str "projection " id " unknown source class " bad-src)}
            (not (vector? (:loss-declaration m)))
            {:verdict :reject :reason :oac/invalid-module-header :detail (str "projection " id " requires :loss-declaration vector")}
            :else nil))

        spec-document
        (let [bad-sec (first (remove #(contains? (:spec-sections env) %) (:sections m)))
              bad-ng (first (remove #(contains? (:non-goals env) %) (:non-goals m)))
              bad-adr (first (remove #(contains? (:decision-records env) %) (:decision-records m)))
              bad-ph (first (remove #(contains? (:migration-phases env) %) (:migration-phases m)))
              proj (:projection m)]
          (cond
            (and (contains? m :adr-key) (not (valid-adr-key? (:adr-key m))))
            {:verdict :reject :reason :oac/invalid-adr-key :detail (str "spec-document " id " invalid repo:path :adr-key " (pr-str (:adr-key m)))}
            (not (non-empty-str? (:title m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :title")}
            (not (non-empty-str? (:schema-version m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :schema-version")}
            (not (contains? (:qualifications env) (:status m)))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown :status " (:status m))}
            (not (non-empty-str? (:authority m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :authority")}
            (not (non-empty-str? (:target-path m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :target-path")}
            (not (non-empty-str-vec? (:ontology-imports m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :ontology-imports vector")}
            (not (and (vector? (:sections m)) (seq (:sections m))))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :sections vector")}
            (and proj (not (contains? (:projections env) proj)))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown :projection " proj)}
            bad-sec {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown section " bad-sec)}
            bad-ng {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown non-goal " bad-ng)}
            bad-adr {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown decision-record " bad-adr)}
            bad-ph {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown migration-phase " bad-ph)}
            :else nil))

        spec-section
        (let [bad-ref (first (remove #(any-declared-id? env %) (:references m)))
              proj-ids (mapcat :ids (:project-from-ontology m))
              bad-proj-id (first (remove #(any-declared-id? env %) proj-ids))]
          (cond
            (not (integer? (:order m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-section " id " requires integer :order")}
            (not (non-empty-str? (:heading m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-section " id " requires non-empty :heading")}
            (not (non-empty-str? (:summary m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-section " id " requires non-empty :summary")}
            bad-ref {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-section " id " references unknown ontology ID " bad-ref)}
            bad-proj-id {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-section " id " projection references unknown ontology ID " bad-proj-id)}
            :else nil))

        decision-record
        (let [sup (:superseded-by m)
              bad-claim (first (remove #(contains? (:claims env) %) (:governed-claims m)))
              bad-inv (first (remove #(contains? (:invariants env) %) (:governed-invariants m)))]
          (cond
            (and (contains? m :adr-key) (not (valid-adr-key? (:adr-key m))))
            {:verdict :reject :reason :oac/invalid-adr-key :detail (str "decision-record " id " invalid repo:path :adr-key " (pr-str (:adr-key m)))}
            (not (contains? allowed-adr-statuses (:status m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " invalid :status " (:status m))}
            (not (non-empty-str? (:context m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " requires non-empty :context")}
            (not (non-empty-str? (:decision m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " requires non-empty :decision")}
            (not (non-empty-str-vec? (:consequences m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " requires non-empty :consequences string vector")}
            (and (some? sup) (not (contains? (:decision-records env) sup)))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "decision-record " id " unknown :superseded-by " sup)}
            bad-claim {:verdict :reject :reason :oac/dangling-reference :detail (str "decision-record " id " unknown governed claim " bad-claim)}
            bad-inv {:verdict :reject :reason :oac/dangling-reference :detail (str "decision-record " id " unknown governed invariant " bad-inv)}
            :else nil))

        non-goal
        (let [bad-inv (first (remove #(contains? (:invariants env) %) (:governed-invariants m)))]
          (cond
            (not (non-empty-str? (:statement m)))
            {:verdict :reject :reason :oac/invalid-non-goal :detail (str "non-goal " id " requires non-empty :statement")}
            (not (non-empty-str? (:rationale m)))
            {:verdict :reject :reason :oac/invalid-non-goal :detail (str "non-goal " id " requires non-empty :rationale")}
            bad-inv {:verdict :reject :reason :oac/dangling-reference :detail (str "non-goal " id " unknown governed invariant " bad-inv)}
            :else nil))

        migration-phase
        (cond
          (not (integer? (:order m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires integer :order")}
          (not (non-empty-str? (:title m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :title")}
          (not (non-empty-str-vec? (:preconditions m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :preconditions vector")}
          (not (non-empty-str-vec? (:deliverables m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :deliverables vector")}
          (not (non-empty-str? (:exit-gate m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :exit-gate")}
          :else nil)

        nil))))

(defn load-and-validate-module [file-path seen]
  (let [src (slurp file-path)
        parsed (read-pure-forms src)]
    (if (= :reject (:verdict parsed))
      parsed
      (let [forms (:forms parsed)
            root (first forms)]
        (cond
          (not= 1 (count forms))
          {:verdict :reject :reason :oac/invalid-module-header :detail "module must contain exactly one top-level (ontology ...) form"}
          (not (and (list? root) (= 'ontology (first root)) (symbol? (second root))))
          {:verdict :reject :reason :oac/invalid-module-header :detail "top-level form must be (ontology <symbol> ...)"}
          :else
          (let [ipld (form->ipld root)
                bytes (encode-dag-cbor ipld)
                cid (cid-of bytes)
                [hdr decls] (split-header-and-decls (drop 2 root))
                imp-res (load-imports (:imports hdr) seen)]
            (if (= :reject (:verdict imp-res))
              imp-res
              (let [local-env (collect-declarations decls)
                    full-env (merge-env (:env imp-res) local-env)
                    bad (first (keep #(validate-decl full-env %) decls))]
                (if bad
                  bad
                  {:verdict :accept
                   :module (second root)
                   :cid cid
                   :bytes (alength bytes)
                   :decls (count decls)
                   :env full-env})))))))))

;; ============================================================================
;; 4. Runner
;; ============================================================================

(def failures (atom []))

(defn report! [ok? label & [detail]]
  (println (if ok? "PASS" "FAIL") label (if detail (pr-str detail) ""))
  (when-not ok? (swap! failures conj label)))

(defn parse-manifest [path]
  (let [res (read-pure-forms (slurp path))]
    (when (= :reject (:verdict res))
      (throw (ex-info "manifest failed L0 pure-form check" res)))
    (let [root (first (:forms res))
          _ (when-not (and (list? root) (= 'oac-conformance-manifest (first root)))
              (throw (ex-info "invalid manifest head" {:head (first root)})))
          m (clause-map (drop 2 root))
          cases (mapv (fn [c]
                        (let [cm (clause-map (drop 2 c))]
                          (assoc cm :id (second c))))
                      (:cases m))
          spec-cases (mapv (fn [c]
                             (let [cm (clause-map (drop 2 c))]
                               (assoc cm :id (second c))))
                           (:spec-markdown-cases m))]
      (assoc m :cases cases :spec-markdown-cases spec-cases
             :cid (cid-of (encode-dag-cbor (form->ipld root)))))))

(defn run-check []
  (let [manifest (parse-manifest (conf-path "manifest.kotoba"))]
    (report! (valid-cidv1-base32? (:cid manifest))
             "manifest: manifest.kotoba is pure S-form and encodes to canonical DAG-CBOR CIDv1"
             {:cid (:cid manifest) :cases (count (:cases manifest))})

    ;; Validate core vocabulary + comment-invariance control
    (let [core-res (load-and-validate-module (:core-vocabulary manifest) #{(:core-vocabulary manifest)})
          core-with-comment (str "; extra comment\n\n" (slurp (:core-vocabulary manifest)) "\n; trailing\n")
          p2 (read-pure-forms core-with-comment)
          cid2 (when (= :ok (:verdict p2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms p2))))))]
      (report! (= :accept (:verdict core-res))
               "core vocabulary: lang/ontology-as-code.kotoba passes L0 + L1"
               (select-keys core-res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= :accept (:verdict core-res)) (= (:cid core-res) cid2))
               "core vocabulary L0: canonical DAG-CBOR CID is invariant under comments and whitespace"
               {:cid (:cid core-res)}))

    ;; Validate normative examples
    (let [ex-res (load-and-validate-module (:examples manifest) #{(:examples manifest)})]
      (report! (= :accept (:verdict ex-res))
               "examples: lang/ontology-as-code-examples.kotoba passes L0 + L1"
               (select-keys ex-res [:verdict :module :cid :bytes :decls :reason :detail])))

    ;; Validate Phase 2 canonical claims ontology + legacy EDN semantic parity
    (let [claims-path "lang/claims.kotoba"
          claims-res (load-and-validate-module claims-path #{claims-path})
          raw-parsed (read-pure-forms (slurp claims-path))
          root (first (:forms raw-parsed))
          [hdr decls] (split-header-and-decls (drop 2 root))
          claim-decls (filter #(and (list? %) (= 'claim (first %))) decls)
          safety-projected (mapv (fn [d]
                                   (let [m (clause-map (drop 2 d))]
                                     {:id (second d)
                                      :claim (:statement m)
                                      :owner (:owner m)
                                      :tcb (:tcb m)
                                      :negative-evidence (mapv #(:source-ref (clause-map (rest %))) (:negative-evidence m))
                                      :residual-risk (:residual-risk m)}))
                                 (filter #(= :safety-claim (:kind (clause-map (drop 2 %)))) claim-decls))
          product-projected (mapv (fn [d]
                                    (let [m (clause-map (drop 2 d))]
                                      {:id (second d)
                                       :status (:qualification m)
                                       :headline (:headline m)
                                       :body (:statement m)
                                       :evidence (mapv #(:source-ref (clause-map (rest %))) (:evidence m))}))
                                  (filter #(= :product-claim (:kind (clause-map (drop 2 %)))) claim-decls))
          legacy-safety (edn/read-string (slurp "lang/safety-claims.edn"))
          legacy-defaults (edn/read-string (slurp "lang/product-defaults.edn"))
          all-locators (mapcat (fn [d]
                                 (let [m (clause-map (drop 2 d))]
                                   (concat (:evidence m) (:negative-evidence m))))
                               claim-decls)
          locators-cid-ok? (every? (fn [loc]
                                     (let [lm (clause-map (rest loc))
                                           expected-cid (cid-of (encode-dag-cbor {"schema" "kotoba/evidence-ref/v1"
                                                                                  "source-ref" (:source-ref lm)}))]
                                       (= expected-cid (nth (:cid lm) 2))))
                                   all-locators)]
      (report! (= :accept (:verdict claims-res))
               "claims: lang/claims.kotoba passes L0 + L1"
               (select-keys claims-res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= (:safety-claims-as-of hdr) (:kotoba.lang.safety-claims/as-of legacy-safety))
                    (= (:safety-claims-qualification hdr) (:kotoba.lang.safety-claims/qualification legacy-safety))
                    (= safety-projected (:claims legacy-safety)))
               "claims parity: lang/claims.kotoba :safety-claim projection matches lang/safety-claims.edn exactly"
               {:count (count safety-projected)})
      (report! (and (= (:product-defaults-as-of hdr) (:as-of legacy-defaults))
                    (= product-projected (:claims legacy-defaults)))
               "claims parity: lang/claims.kotoba :product-claim projection matches lang/product-defaults.edn exactly"
               {:count (count product-projected)})
      (report! locators-cid-ok?
               "claims evidence: every evidence-locator CID in lang/claims.kotoba matches canonical DAG-CBOR digest"
               {:locators (count all-locators)}))

    ;; Validate Phase 4A canonical site registries ontology + 100% legacy EDN parity
    (let [reg-path "lang/site-registries.kotoba"
          reg-res (load-and-validate-module reg-path #{reg-path})
          reg-with-comment (str "; Phase 4A comment control\n\n" (slurp reg-path) "\n; trailing\n")
          rp2 (read-pure-forms reg-with-comment)
          cid2 (when (= :ok (:verdict rp2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms rp2))))))
          raw-parsed (read-pure-forms (slurp reg-path))
          root (first (:forms raw-parsed))
          [_ decls] (split-header-and-decls (drop 2 root))
          inst-decls (filter #(and (list? %) (= 'instance (first %))) decls)
          site-regs (filter #(= :kotoba/SiteRegistry (second %)) inst-decls)
          surface-bounds (filter #(= :kotoba/SurfaceAbsentBoundary (second %)) inst-decls)
          search-contracts (filter #(= :kotoba/SearchIndexContract (second %)) inst-decls)]
      (report! (= :accept (:verdict reg-res))
               "site-registries: lang/site-registries.kotoba passes L0 + L1"
               (select-keys reg-res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= :accept (:verdict reg-res)) (= (:cid reg-res) cid2))
               "site-registries L0: canonical DAG-CBOR CID is invariant under comments and whitespace"
               {:cid (:cid reg-res)})
      (report! (= 8 (count site-regs))
               "site-registries count: all 8 static site registries declared in lang/site-registries.kotoba"
               {:count (count site-regs)})
      (doseq [d site-regs]
        (let [rid (nth d 2)
              m (clause-map (drop 3 d))
              legacy-path (:legacy-path m)
              legacy-val (edn/read-string (slurp legacy-path))]
          (report! (= (:payload m) legacy-val)
                   (str "site-registries parity: " rid " matches " legacy-path " losslessly")
                   {:id rid :legacy-path legacy-path :consumer (:site-consumer m)})))
      (let [legacy-invs (:invariants (edn/read-string (slurp "lang/surface-status.edn")))
            bounds-ok?
            (and (= 6 (count surface-bounds))
                 (every? (fn [d]
                           (let [m (clause-map (drop 3 d))
                                 inv (get legacy-invs (:invariant-key m))]
                             (and (some? inv)
                                  (= (:disposition m) (:disposition inv))
                                  (= (:shielding-axis m) (:shielding-axis inv))
                                  (= (:enforcement m) (:enforcement inv))
                                  (= (:surface m) (set (:surface inv)))
                                  (= (:admitted-via-elaboration m) (set (or (:admitted-via-elaboration inv) #{})))
                                  (= (:admitted-via-pure-core-elaboration m) (set (or (:admitted-via-pure-core-elaboration inv) #{})))
                                  (= (:reason m) (:reason inv)))))
                         surface-bounds))]
        (report! bounds-ok?
                 "site-registries parity: 6 :kotoba/SurfaceAbsentBoundary instances match lang/surface-status.edn :invariants exactly"
                 {:count (count surface-bounds)}))
      (let [sc (first search-contracts)
            sm (when sc (clause-map (drop 3 sc)))
            idx (edn/read-string (slurp "docs/search-index.edn"))
            req-keys (:required-entry-keys sm)
            sc-ok? (and (some? sm)
                        (= (:entry-count sm) (count idx))
                        (= (:kind-counts sm) (frequencies (map :kind idx)))
                        (every? (fn [entry] (every? #(contains? entry %) req-keys)) idx))]
        (report! sc-ok?
                 "site-registries parity: :registry/search-index-contract matches docs/search-index.edn schema & counts"
                 {:entries (count idx) :kinds (frequencies (map :kind idx))})))

    ;; Validate every conformance case
    (doseq [{:keys [id kind expected-reason file]} (:cases manifest)]
      (let [fpath (conf-path file)
            res (load-and-validate-module fpath #{fpath})]
        (if (= kind :accept)
          (report! (= :accept (:verdict res))
                   (str "case " id " (accept)")
                   (select-keys res [:verdict :cid :bytes :reason :detail]))
          (report! (and (= :reject (:verdict res)) (= expected-reason (:reason res)))
                   (str "case " id " (reject " expected-reason ")")
                   (select-keys res [:verdict :reason :detail])))))

    ;; Ensure every negative case exercises a distinct rejection reason
    (let [neg-reasons (map :expected-reason (filter #(= :reject (:kind %)) (:cases manifest)))]
      (report! (= (count neg-reasons) (count (set neg-reasons)))
               "conformance: every negative fixture tests a distinct rejection reason"
               {:count (count neg-reasons) :reasons (vec neg-reasons)}))

    ;; Additive Inc/RIPO profile conformance (separate checker module; v1 unchanged).
    ;; Keep the v1 manifest untouched because site/native/ontology_page.kotoba
    ;; seals its bytes into the v1 discovery manifest CID.
    (let [inc-checker "scripts/check-ontology-as-code-inc-ripo.bb"]
      (let [proc-res (shell/sh "bb" inc-checker "check")
            out (str/trim (str (:out proc-res) (:err proc-res)))]
        (println out)
        (report! (zero? (:exit proc-res))
                 "inc-ripo conformance: additive profile suite passes fail-closed checks"
                 {:exit (:exit proc-res) :checker inc-checker})))

    ;; Validate docs/ADR vocabulary + spec SSOT (if declared in manifest)
    (when-let [docs-vocab (:docs-vocabulary manifest)]
      (let [res (load-and-validate-module docs-vocab #{docs-vocab})]
        (report! (= :accept (:verdict res))
                 (str "docs vocabulary: " docs-vocab " passes L0 + L1")
                 (select-keys res [:verdict :module :cid :bytes :decls :reason :detail]))))

    (when-let [spec-ssot (:spec-ssot manifest)]
      (let [res (load-and-validate-module spec-ssot #{spec-ssot})]
        (report! (= :accept (:verdict res))
                 (str "spec SSOT: " spec-ssot " passes L0 + L1")
                 (select-keys res [:verdict :module :cid :bytes :decls :reason :detail]))))

    ;; Validate spec-markdown conformance fixtures & fail-closed drift gate
    (doseq [{:keys [id kind expected-reason file spec-file]} (:spec-markdown-cases manifest)]
      (cond
        (= kind :accept)
        (let [fpath (conf-path file)
              res (load-and-validate-module fpath #{fpath})]
          (report! (= :accept (:verdict res))
                   (str "spec-markdown case " id " (accept)")
                   (select-keys res [:verdict :cid :bytes :reason :detail])))

        (= kind :reject)
        (let [fpath (conf-path file)
              res (load-and-validate-module fpath #{fpath})]
          (report! (and (= :reject (:verdict res)) (= expected-reason (:reason res)))
                   (str "spec-markdown case " id " (reject " expected-reason ")")
                   (select-keys res [:verdict :reason :detail])))

        (= kind :drift-reject)
        (let [sp (conf-path spec-file)
              tp (conf-path file)
              proc-res (shell/sh "bb" (or (:projector manifest) "scripts/project-ontology-docs.bb")
                                 "check" "--spec" sp "--target" tp)
              out (str/trim (str (:out proc-res) (:err proc-res)))
              hit? (and (not (zero? (:exit proc-res)))
                        (str/includes? out (pr-str expected-reason)))]
          (report! hit?
                   (str "spec-markdown case " id " (drift-reject " expected-reason ")")
                   {:exit (:exit proc-res) :reason expected-reason :output (subs out 0 (min (count out) 240))}))))

    ;; Live fail-closed zero-drift check for generated docs/lang/ontology-as-code.md
    (when-let [projector (:projector manifest)]
      (let [proc-res (shell/sh "bb" projector "check")
            out (str/trim (str (:out proc-res) (:err proc-res)))]
        (report! (zero? (:exit proc-res))
                 "spec-markdown live drift gate: generated docs/lang/ontology-as-code.md matches SSOT byte-for-byte"
                 {:exit (:exit proc-res) :output (subs out 0 (min (count out) 240))})))

    (println)
    (if (seq @failures)
      (do (println (count @failures) "FAILED") (System/exit 1))
      (println "ALL PASS"))))

(let [[cmd] *command-line-args*]
  (case (or cmd "check")
    "check" (run-check)
    (do (println "Usage: bb scripts/check-ontology-as-code-conformance.bb check")
        (System/exit 2))))
