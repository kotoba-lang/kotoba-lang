#!/usr/bin/env bb
;; Kotoba / Amu Fast Sandbox Ontology & Conformance Checker (KOTOBA-1042 / KOTOBA-1041).
;;
;; Hosted tooling (Babashka), not a native gate (see native/src/kotoba/lang/fast_sandbox.kotoba
;; and native/test/kotoba/lang/fast_sandbox_test.kotoba for the Amu-checked native core).
;; Verifies:
;;   L0: Pure Kotoba S-form lexical purity (lang/pure-form.edn), IPLD Data Model
;;       lowering (lang/pure-form.ipldsch), strict DAG-CBOR encoding, exact
;;       pinned byte count (44,089), exact CIDv1, and comment/whitespace invariance
;;       for lang/fast-sandbox-ontology.kotoba.
;;   L1: Closed OaC declaration heads, CID-kind separation across all Fast Sandbox
;;       disjoint CID types, cross-module referential integrity, Action Data !=
;;       Authority invariants, explicit projection :loss-declaration, and
;;       Fast Sandbox fail-closed invariants (no raw handles in checkpoint, no
;;       raw secrets, no auto-replay of :unknown journal turns, Android OS VM
;;       plane only per ADR-0011).
;;
;; Usage (from repository root):
;;   bb scripts/check-fast-sandbox-conformance.bb check

(ns check-fast-sandbox-conformance
  (:require [clojure.edn :as edn]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]))

(def conf-dir "lang/fast-sandbox-conformance")
(defn conf-path [& xs] (str/join "/" (cons conf-dir xs)))

;; ============================================================================
;; 1. Base32 / CIDv1 / Strict DAG-CBOR (exact match with OaC conformance)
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

(defn form->ipld [x]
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

(defn scan-pure-form-syntax [^String src]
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

(defn read-pure-forms [^String src]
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
;; 3. L1 OaC + Fast Sandbox Schema & Fail-Closed Invariant Checker
;; ============================================================================

(def allowed-decl-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection})

(def raw-handle-keys
  #{:raw-handle :handle :raw-ptr :pointer :fd :host-object})

(def secret-markers ["sk-" "ghp_" "Bearer " "-----BEGIN"])

(defn form-contains-secret? [x]
  (cond
    (string? x) (boolean (some #(str/includes? x %) secret-markers))
    (map? x) (boolean (some (fn [[k v]] (or (form-contains-secret? k) (form-contains-secret? v))) x))
    (coll? x) (boolean (some form-contains-secret? x))
    :else false))

(defn form-contains-raw-handle? [x]
  (cond
    (map? x) (boolean (some (fn [[k v]]
                              (or (contains? raw-handle-keys k)
                                  (and (= k :kind) (contains? #{:handle :raw-handle :raw-ptr :pointer} v))
                                  (form-contains-raw-handle? v)))
                            x))
    (list? x) (boolean (or (contains? raw-handle-keys (first x))
                           (some form-contains-raw-handle? (rest x))))
    (coll? x) (boolean (some form-contains-raw-handle? x))
    :else false))

(defn clause-map [clauses]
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
           action (update env :actions assoc id m)
           ruleset (update env :rulesets assoc id m)
           projection (update env :projections assoc id m)
           env))))
   {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
    :qualifications {} :forbidden-claims {} :claims {} :actions {}
    :rulesets {} :projections {}}
   decls))

(defn merge-env [a b] (merge-with merge a b))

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
          :qualifications {} :forbidden-claims {} :claims {} :actions {}
          :rulesets {} :projections {}}}
   imports))

(defn type-known? [env t]
  (or (contains? (:datatypes env) t)
      (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn class-or-iface? [env t]
  (or (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn validate-fast-sandbox-instance [cls inst-id im raw-clauses]
  (case cls
    :fast-sandbox/SandboxCheckpoint
    (cond
      (form-contains-raw-handle? raw-clauses)
      {:verdict :reject :reason :fast-sandbox/raw-handle-in-checkpoint
       :detail (str "SandboxCheckpoint " inst-id " embeds forbidden raw handle/pointer")}
      (form-contains-secret? raw-clauses)
      {:verdict :reject :reason :fast-sandbox/secret-exposed-to-guest
       :detail (str "SandboxCheckpoint " inst-id " embeds forbidden raw secret marker")}
      :else
      (or (check-typed-cid :cid/sandbox-checkpoint (:checkpoint-cid im) (str "SandboxCheckpoint " inst-id " :checkpoint-cid"))
          (check-typed-cid :cid/value (:world-root-cid im) (str "SandboxCheckpoint " inst-id " :world-root-cid"))
          (check-typed-cid :cid/source-lock (:source-lock-cid im) (str "SandboxCheckpoint " inst-id " :source-lock-cid"))
          (check-typed-cid :cid/definition-v2 (:root-definition-cid im) (str "SandboxCheckpoint " inst-id " :root-definition-cid"))
          (check-typed-cid :cid/effect-journal (:journal-head-cid im) (str "SandboxCheckpoint " inst-id " :journal-head-cid"))
          (when-let [pcp (:parent-checkpoint-cid im)]
            (check-typed-cid :cid/sandbox-checkpoint pcp (str "SandboxCheckpoint " inst-id " :parent-checkpoint-cid")))))

    :fast-sandbox/CredentialCardGrant
    (cond
      (form-contains-secret? raw-clauses)
      {:verdict :reject :reason :fast-sandbox/secret-exposed-to-guest
       :detail (str "CredentialCardGrant " inst-id " embeds forbidden raw secret")}
      :else
      (or (check-typed-cid :cid/credential-card-ref (:credential-card-cid im) (str "CredentialCardGrant " inst-id " :credential-card-cid"))
          (check-typed-cid :cid/admission (:admission-cid im) (str "CredentialCardGrant " inst-id " :admission-cid"))))

    :fast-sandbox/EffectJournalEntry
    (cond
      (and (= :unknown (:commit-state im)) (true? (:auto-replay im)))
      {:verdict :reject :reason :fast-sandbox/unknown-commit-auto-replay-forbidden
       :detail (str "EffectJournalEntry " inst-id " enables auto-replay on :unknown commit-state")}
      :else
      (or (check-typed-cid :cid/effect-journal (:journal-cid im) (str "EffectJournalEntry " inst-id " :journal-cid"))
          (when-let [rvc (:result-value-cid im)]
            (check-typed-cid :cid/value rvc (str "EffectJournalEntry " inst-id " :result-value-cid")))))

    :fast-sandbox/ExecutionPlane
    (let [tier (:plane-tier im)
          vm-kind (:vm-guest-os im)]
      (when (or (= tier :awai-vm-linux) (= vm-kind :linux-lima) (= vm-kind :awai-vm-linux))
        {:verdict :reject :reason :fast-sandbox/retired-linux-vm-premise
         :detail (str "ExecutionPlane " inst-id " uses retired Linux guest VM premise (ADR-0011 requires Android OS / Awai OS only)")}))

    :fast-sandbox/SandboxPolicy
    (or (check-typed-cid :cid/admission (:admission-cid im) (str "SandboxPolicy " inst-id " :admission-cid"))
        (when (and (integer? (:host-mounts-count im)) (pos? (:host-mounts-count im)))
          {:verdict :reject :reason :fast-sandbox/unreviewed-egress-denied
           :detail (str "SandboxPolicy " inst-id " permits non-zero host mounts")}))

    :fast-sandbox/EffectReceipt
    (or (check-typed-cid :cid/execution-receipt (:receipt-cid im) (str "EffectReceipt " inst-id " :receipt-cid"))
        (check-typed-cid :cid/admission (:admission-cid im) (str "EffectReceipt " inst-id " :admission-cid")))

    nil))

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
            :else nil))

        property
        (cond
          (not (class-or-iface? env (:domain m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "property " id " unknown domain " (:domain m))}
          (not (type-known? env (:range m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "property " id " unknown range " (:range m))}
          :else nil)

        relation
        (cond
          (not (class-or-iface? env (:domain m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "relation " id " unknown domain " (:domain m))}
          (not (class-or-iface? env (:range m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "relation " id " unknown range " (:range m))}
          :else nil)

        instance
        (let [cls (second d)
              inst-id (nth d 2)
              raw-clauses (drop 3 d)
              im (clause-map raw-clauses)]
          (if-not (contains? (:classes env) cls)
            {:verdict :reject :reason :oac/dangling-reference :detail (str "instance " inst-id " unknown class " cls)}
            (validate-fast-sandbox-instance cls inst-id im raw-clauses)))

        action
        (let [eff (:effect-row m)
              caps (:capabilities m)
              modes (:modes m)
              auth (:authority-source m)
              receipt (:receipt-required m)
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
            :else nil))

        projection
        (let [bad-src (first (remove #(class-or-iface? env %) (:source-classes m)))
              ld (:loss-declaration m)]
          (cond
            bad-src {:verdict :reject :reason :oac/dangling-reference :detail (str "projection " id " unknown source class " bad-src)}
            (not (and (vector? ld) (every? string? ld)))
            {:verdict :reject :reason :oac/missing-loss-declaration
             :detail (str "projection " id " requires explicit :loss-declaration string vector")}
            :else nil))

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
          _ (when-not (and (list? root) (= 'fast-sandbox-conformance-manifest (first root)))
              (throw (ex-info "invalid manifest head" {:head (first root)})))
          m (clause-map (drop 2 root))
          cases (mapv (fn [c]
                        (let [cm (clause-map (drop 2 c))]
                          (assoc cm :id (second c))))
                      (:cases m))]
      (assoc m :cases cases :cid (cid-of (encode-dag-cbor (form->ipld root)))))))

(defn run-check []
  (let [manifest (parse-manifest (conf-path "manifest.kotoba"))]
    (report! (valid-cidv1-base32? (:cid manifest))
             "manifest: manifest.kotoba is pure S-form and encodes to canonical DAG-CBOR CIDv1"
             {:cid (:cid manifest) :cases (count (:cases manifest))})

    ;; Validate lang/fast-sandbox-ontology.kotoba against pinned CIDv1, byte count & declaration count
    (let [onto-path (:ontology manifest)
          res (load-and-validate-module onto-path #{onto-path})
          with-comment (str "; extra leading comment\n\n" (slurp onto-path) "\n; trailing comment\n")
          p2 (read-pure-forms with-comment)
          cid2 (when (= :ok (:verdict p2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms p2))))))]
      (report! (= :accept (:verdict res))
               "ontology: lang/fast-sandbox-ontology.kotoba passes L0 + L1"
               (select-keys res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (= (:expected-bytes manifest) (:bytes res))
               "ontology L0: exact DAG-CBOR byte count matches pinned 44,089"
               {:expected (:expected-bytes manifest) :actual (:bytes res)})
      (report! (= (:expected-cid manifest) (:cid res))
               "ontology L0: exact DAG-CBOR CIDv1 matches pinned digest"
               {:expected (:expected-cid manifest) :actual (:cid res)})
      (report! (= (:expected-decls manifest) (:decls res))
               "ontology L1: exact declaration count matches pinned 101"
               {:expected (:expected-decls manifest) :actual (:decls res)})
      (report! (and (= :accept (:verdict res)) (= (:cid res) cid2))
               "ontology L0: canonical DAG-CBOR CIDv1 is invariant under comments and whitespace"
               {:cid (:cid res)}))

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

    (println)
    (if (seq @failures)
      (do (println (count @failures) "FAILED") (System/exit 1))
      (println "ALL PASS"))))

(let [[cmd] *command-line-args*]
  (case (or cmd "check")
    "check" (run-check)
    (do (println "Usage: bb scripts/check-fast-sandbox-conformance.bb check")
        (System/exit 2))))
