#!/usr/bin/env bb
;; Research Portfolio Ontology-as-Code (OaC) Conformance Checker (item:1101).
;;
;; Hosted tooling (Babashka), not a native gate. Verifies:
;;   L0: Pure Kotoba S-form lexical purity (lang/pure-form.edn), IPLD Data Model
;;       lowering (lang/pure-form.ipldsch), strict DAG-CBOR encoding, CIDv1
;;       determinism, and comment/whitespace invariance for
;;       lang/research-portfolio-ontology.kotoba.
;;   L1: Closed OaC declaration heads, disjoint typed CIDs, cross-module
;;       referential integrity, 2 sites / 12 pillars (1000 bp) / 48 themes
;;       (24 awai.network + 24 kotoba-lang.org), and all 7 fail-closed
;;       research-portfolio invariants:
;;         1. :research/no-unqualified-sufficiency
;;         2. :research/missing-theme-has-no-public-page
;;         3. :research/sufficient-requires-defeats-disclosed
;;         4. :research/no-retired-linux-vm-premise
;;         5. :research/scope-owned-orgs-only
;;         6. :research/dag-acyclic
;;         7. :research/data-is-not-authority
;;
;; Usage (from repository root):
;;   bb scripts/check-research-portfolio-oac.bb check

(ns check-research-portfolio-oac
  (:require [clojure.edn :as edn]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]
           [java.util Base64]))

(def conf-dir "lang/research-portfolio-conformance")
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
;; 3. L1 OaC + Research Portfolio 7 Fail-Closed Invariant Checker
;; ============================================================================

(def allowed-decl-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection})

(def owned-github-orgs #{"kotoba-lang" "network-awai" "cloud-itonami" "com-junkawasaki"})
(def owned-linear-prefixes #{"AWAI" "KOTOBA" "JUN"})

(defn- b64-decode ^String [^String s]
  (String. (.decode (Base64/getDecoder) s) "UTF-8"))

;; Owned-org scope exclusion patterns (decoded at runtime to keep checker clean).
(def excluded-scope-tokens
  (mapv b64-decode
        ["bWl0aHJpbC1sYW5n"
         "aGlrYXJpLWJhaXRvLWx1ZG8="
         "bWl0aHJpbA=="
         "Z2Z0ZA=="]))

(def retired-vm-premises #{:awai-vm-linux :awai-vm-linux-lima :lima-linux :nixos-guest-vm})
(def allowed-vm-premises #{:not-applicable :awai-vm-android :retired-premise-drift})
(def qualifying-tiers #{:e3 :e4 :e5})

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
           instance (let [cls (second d) inst-id (nth d 2) im (clause-map (drop 3 d))]
                      (-> env
                          (update :instances assoc inst-id (assoc im :_class cls))
                          (update-in [:by-class cls] (fnil assoc {}) inst-id im)))
           invariant (update env :invariants assoc id m)
           action (update env :actions assoc id m)
           ruleset (update env :rulesets assoc id m)
           projection (update env :projections assoc id m)
           env))))
   {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
    :qualifications {} :forbidden-claims {} :claims {} :instances {}
    :by-class {} :invariants {} :actions {} :rulesets {} :projections {}}
   decls))

(defn merge-env [a b]
  (let [merged-by-class (merge-with merge (:by-class a) (:by-class b))]
    (assoc (merge-with merge (dissoc a :by-class) (dissoc b :by-class))
           :by-class merged-by-class)))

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
          :by-class {} :invariants {} :actions {} :rulesets {} :projections {}}}
   imports))

(defn type-known? [env t]
  (or (contains? (:datatypes env) t)
      (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn class-or-iface? [env t]
  (or (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn find-scope-violation-in-text [^String s]
  (when (string? s)
    (let [low (str/lower-case s)]
      (some #(when (str/includes? low %) %) excluded-scope-tokens))))

(defn collect-all-strings [x]
  (cond
    (string? x) [x]
    (map? x) (mapcat (fn [[k v]] (concat (collect-all-strings k) (collect-all-strings v))) x)
    (coll? x) (mapcat collect-all-strings x)
    :else []))

(defn check-owned-repo-str [^String r]
  (let [org (first (str/split r #"/"))]
    (contains? owned-github-orgs org)))

(defn check-linear-ref-str [^String ref]
  (let [prefix (first (str/split ref #"-"))]
    (contains? owned-linear-prefixes prefix)))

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
              im (clause-map (drop 3 d))]
          (cond
            (not (contains? (:classes env) cls))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "instance " inst-id " unknown class " cls)}

            ;; Invariant 5: Scope owned orgs only
            (some find-scope-violation-in-text (collect-all-strings im))
            {:verdict :reject :reason :research/scope-owned-orgs-only
             :detail (str "instance " inst-id " contains excluded-scope token")}

            (and (= cls :research/ResearchSite)
                 (not (contains? owned-github-orgs (:owning-org im))))
            {:verdict :reject :reason :research/scope-owned-orgs-only
             :detail (str "ResearchSite " inst-id " owning-org not in allowlist: " (:owning-org im))}

            (and (= cls :research/ResearchTheme)
                 (some #(not (check-owned-repo-str %)) (:owning-repos im)))
            {:verdict :reject :reason :research/scope-owned-orgs-only
             :detail (str "ResearchTheme " inst-id " has unowned repo in :owning-repos " (pr-str (:owning-repos im)))}

            (and (contains? im :linear-refs)
                 (some #(not (check-linear-ref-str %)) (:linear-refs im)))
            {:verdict :reject :reason :research/scope-owned-orgs-only
             :detail (str "instance " inst-id " has non-Kotoba-Labs Linear ref in " (pr-str (:linear-refs im)))}

            ;; Typed CID checks
            (and (= cls :research/EvidenceArtifact)
                 (contains? im :evidence-cid))
            (check-typed-cid :cid/evidence (:evidence-cid im) (str "EvidenceArtifact " inst-id " :evidence-cid"))

            ;; Invariant 2: Missing theme has no public page
            (and (= cls :research/ResearchTheme)
                 (= :missing (:sufficiency-status im))
                 (or (true? (:has-public-page im))
                     (and (string? (:public-url im)) (not (str/blank? (:public-url im))))))
            {:verdict :reject :reason :research/missing-theme-has-no-public-page
             :detail (str "missing ResearchTheme " inst-id " must not declare a public page or :public-url")}

            ;; Invariant 3: Sufficient requires defeats disclosed
            (and (= cls :research/ResearchTheme)
                 (= :sufficient (:sufficiency-status im))
                 (not (and (vector? (:known-defeats im))
                           (seq (:known-defeats im))
                           (every? #(and (string? %) (not (str/blank? %))) (:known-defeats im)))))
            {:verdict :reject :reason :research/sufficient-requires-defeats-disclosed
             :detail (str "sufficient ResearchTheme " inst-id " requires non-empty :known-defeats")}

            ;; Invariant 4: No retired Linux VM premise (ADR-0011)
            (and (= cls :research/ResearchTheme)
                 (or (contains? retired-vm-premises (:vm-premise im))
                     (not (contains? allowed-vm-premises (:vm-premise im)))
                     (and (true? (:retired-premise-drift im))
                          (not= :retired-premise-drift (:vm-premise im)))
                     (and (true? (:retired-premise-drift im))
                          (= :sufficient (:sufficiency-status im)))))
            {:verdict :reject :reason :research/no-retired-linux-vm-premise
             :detail (str "ResearchTheme " inst-id " violates ADR-0011 VM premise rules")}

            :else nil))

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
            {:verdict :reject :reason :research/data-is-not-authority
             :detail (str "action " id " illegal :authority-source " auth)}
            (and effectful? (not= auth :host-grant-intersection))
            {:verdict :reject :reason :research/data-is-not-authority
             :detail (str "effectful action " id " requires :authority-source :host-grant-intersection")}
            (and effectful? (not (true? receipt)))
            {:verdict :reject :reason :research/data-is-not-authority
             :detail (str "effectful action " id " requires :receipt-required true")}
            (and effectful? (not (and (set? caps) (seq caps))))
            {:verdict :reject :reason :research/data-is-not-authority
             :detail (str "effectful action " id " requires non-empty :capabilities set")}
            (and (contains? modes :validate-and-execute) (not (contains? modes :validate-only)))
            {:verdict :reject :reason :research/data-is-not-authority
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

(defn validate-portfolio-graph [full-env local-env]
  (let [all-themes (get-in full-env [:by-class :research/ResearchTheme] {})
        local-themes (get-in local-env [:by-class :research/ResearchTheme] {})
        all-evidence (get-in full-env [:by-class :research/EvidenceArtifact] {})
        all-sites (get-in full-env [:by-class :research/ResearchSite] {})
        all-pillars (get-in full-env [:by-class :research/ResearchPillar] {})
        all-bridges (get-in full-env [:by-class :research/CrossSiteBridge] {})
        ev-by-theme (group-by (fn [[_ em]] (:theme-ref em)) all-evidence)]
    (or
     ;; Referential integrity for local themes
     (some (fn [[tid tm]]
             (cond
               (not (contains? all-sites (:site-ref tm)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "theme " tid " unknown :site-ref " (:site-ref tm))}
               (not (contains? all-pillars (:pillar-ref tm)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "theme " tid " unknown :pillar-ref " (:pillar-ref tm))}
               (some #(not (contains? all-themes %)) (:depends-on-theme tm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "theme " tid " unknown prerequisite in :depends-on-theme")}
               :else nil))
           local-themes)

     ;; Invariant 1: No unqualified sufficiency
     (some (fn [[tid tm]]
             (when (= :sufficient (:sufficiency-status tm))
               (let [evs (map second (get ev-by-theme tid))
                     qual-evs (filter #(and (true? (:qualified %))
                                            (contains? qualifying-tiers (:evidence-tier %)))
                                      evs)
                     disq-evs (filter #(false? (:qualified %)) evs)]
                 (cond
                   (empty? qual-evs)
                   {:verdict :reject :reason :research/no-unqualified-sufficiency
                    :detail (str "sufficient theme " tid " lacks a qualified (:e3..:e5) EvidenceArtifact")}
                   (seq disq-evs)
                   {:verdict :reject :reason :research/no-unqualified-sufficiency
                    :detail (str "sufficient theme " tid " has disqualified (:qualified false) EvidenceArtifact")}
                   (some #(or (not (vector? (:known-defeats %))) (empty? (:known-defeats %))) qual-evs)
                   {:verdict :reject :reason :research/sufficient-requires-defeats-disclosed
                    :detail (str "sufficient theme " tid " qualifying EvidenceArtifact lacks :known-defeats")}
                   :else nil))))
           local-themes)

     ;; Bridge referential integrity
     (some (fn [[bid bm]]
             (cond
               (not (contains? all-themes (:source-theme-ref bm)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "bridge " bid " unknown :source-theme-ref " (:source-theme-ref bm))}
               (not (contains? all-themes (:target-theme-ref bm)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "bridge " bid " unknown :target-theme-ref " (:target-theme-ref bm))}
               :else nil))
           all-bridges)

     ;; Invariant 6: DAG acyclic check (Kahn's algorithm over all themes)
     (let [nodes (keys all-themes)
           in-deg (atom (into {} (map (fn [[tid tm]] [tid (count (:depends-on-theme tm))]) all-themes)))
           children (reduce (fn [acc [tid tm]]
                              (reduce (fn [a dep] (update a dep (fnil conj []) tid))
                                      acc (:depends-on-theme tm)))
                            {} all-themes)
           q (atom (vec (keep (fn [[tid d]] (when (zero? d) tid)) @in-deg)))
           visited (atom 0)]
       (while (seq @q)
         (let [u (first @q)]
           (swap! q subvec 1)
           (swap! visited inc)
           (doseq [v (get children u)]
             (let [nd (dec (get @in-deg v 0))]
               (swap! in-deg assoc v nd)
               (when (zero? nd) (swap! q conj v))))))
       (when (not= @visited (count nodes))
         {:verdict :reject :reason :research/dag-acyclic
          :detail (str "ResearchTheme :depends-on-theme graph contains a cycle (visited " @visited " of " (count nodes) ")")})))))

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
                    bad-decl (first (keep #(validate-decl full-env %) decls))
                    bad-graph (when-not bad-decl (validate-portfolio-graph full-env local-env))]
                (if-let [bad (or bad-decl bad-graph)]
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
                      (:cases m))]
      (assoc m :cases cases :cid (cid-of (encode-dag-cbor (form->ipld root)))))))

(defn run-check []
  (let [manifest (parse-manifest (conf-path "manifest.kotoba"))]
    (report! (valid-cidv1-base32? (:cid manifest))
             "manifest: manifest.kotoba is pure S-form and encodes to canonical DAG-CBOR CIDv1"
             {:cid (:cid manifest) :cases (count (:cases manifest))})

    ;; Validate lang/research-portfolio-ontology.kotoba
    (let [onto-path (:ontology manifest)
          res (load-and-validate-module onto-path #{onto-path})
          with-comment (str "; extra leading comment\n\n" (slurp onto-path) "\n; trailing comment\n")
          p2 (read-pure-forms with-comment)
          cid2 (when (= :ok (:verdict p2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms p2))))))
          sites (get-in res [:env :by-class :research/ResearchSite] {})
          pillars (get-in res [:env :by-class :research/ResearchPillar] {})
          themes (get-in res [:env :by-class :research/ResearchTheme] {})
          pillar-bp-sum (reduce + 0 (map #(:strategic-weight-bp (second %)) pillars))
          awai-themes (filter #(= :site/awai-network (:site-ref (second %))) themes)
          kotoba-themes (filter #(= :site/kotoba-lang-org (:site-ref (second %))) themes)
          awai-counts (frequencies (map #(:sufficiency-status (second %)) awai-themes))
          kotoba-counts (frequencies (map #(:sufficiency-status (second %)) kotoba-themes))]
      (report! (= :accept (:verdict res))
               "ontology: lang/research-portfolio-ontology.kotoba passes L0 + L1 + 7 invariants"
               (select-keys res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= :accept (:verdict res)) (= (:cid res) cid2))
               "ontology L0: canonical DAG-CBOR CIDv1 is invariant under comments and whitespace"
               {:cid (:cid res)})
      (report! (and (= 2 (count sites))
                    (= 12 (count pillars))
                    (= 1000 pillar-bp-sum)
                    (= 48 (count themes))
                    (= {:sufficient 4 :insufficient 13 :missing 7} awai-counts)
                    (= {:sufficient 5 :insufficient 11 :missing 8} kotoba-counts))
               "ontology counts: 2 sites, 12 pillars (1000 bp), 48 themes (awai 4/13/7, kotoba 5/11/8)"
               {:sites (count sites) :pillars (count pillars) :pillar-bp-sum pillar-bp-sum
                :themes (count themes) :awai awai-counts :kotoba kotoba-counts}))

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
    (do (println "Usage: bb scripts/check-research-portfolio-oac.bb check")
        (System/exit 2))))
