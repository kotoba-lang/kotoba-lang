#!/usr/bin/env bb
;; SpaceX / Starlink Mobile Knowledge Ontology-as-Code (OaC) Conformance Checker
;; (item:1106, item:1113, AWAI-3896, AWAI-3898).
;;
;; Hosted tooling (Babashka, JUN-974), not a native gate. Verifies:
;;   L0: Pure Kotoba S-form lexical purity (lang/pure-form.edn), IPLD Data Model
;;       lowering (lang/pure-form.ipldsch), strict DAG-CBOR encoding, CIDv1
;;       determinism, and comment/whitespace invariance for
;;       lang/spacex-starlink-mobile-ontology.kotoba.
;;   L1: Closed OaC declaration heads, disjoint typed CIDs, cross-module
;;       referential integrity, 10-domain coverage (Wave 1 Domains 1-6 +
;;       Wave 2 Domains 7-10), epistemic status breakdown, and all 11
;;       fail-closed SpaceX / Starlink Mobile invariants:
;;         1.  :spacex/epistemic-status-required-and-closed
;;         2.  :spacex/unverified-commercial-right-fail-closed
;;         3.  :spacex/no-japan-standalone-retail-esim-today
;;         4.  :spacex/forbidden-domain-leak
;;         5.  :spacex/observed-claim-requires-defeats-and-source
;;         6.  :spacex/android-vm-premise-only
;;         7.  :spacex/strategic-path-dag-acyclic
;;         8.  :spacex/data-is-not-authority
;;         9.  :spacex/moto-g05-no-native-esim-claim
;;         10. :spacex/gsma-sas-sm-required-for-smdp-ops
;;         11. :spacex/financial-estimate-epistemic-boundary
;;
;; Usage (from repository root):
;;   bb scripts/check-spacex-starlink-mobile-oac.bb check

(ns check-spacex-starlink-mobile-oac
  (:require [clojure.edn :as edn]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]
           [java.util Base64]
           [java.util.regex Pattern]))

(def conf-dir "lang/spacex-starlink-mobile-conformance")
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
;; 3. L1 OaC + SpaceX / Starlink Mobile 8 Fail-Closed Invariant Checker
;; ============================================================================

(def allowed-decl-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection})

(def owned-github-orgs #{"kotoba-lang" "network-awai" "cloud-itonami" "com-junkawasaki"})
(def owned-linear-prefixes #{"AWAI" "KOTOBA" "JUN"})

(def allowed-epistemic-statuses
  #{:observed_public_primary
    :observed_internal
    :unverified_pending_spacex_written_response
    :strategic_inference})

(def allowed-domains
  #{:domain-1-corporate-legal
    :domain-2-satellite-radio
    :domain-3-spectrum-regulatory
    :domain-4-carrier-ecosystem
    :domain-5-awai-android-esim
    :domain-6-strategic-epistemic
    :domain-7-enterprise-launch-products
    :domain-8-global-competitors
    :domain-9-mvno-hardware-execution
    :domain-10-intl-regulation-archive})

(def allowed-vm-premises #{:not-applicable :awai-vm-android})

(def allowed-evidence-grades
  #{:audited-sec-or-primary-filing
    :official-corporate-announcement
    :analyst-or-press-estimate
    :internal-engineering-observation})

(def allowed-archive-backends #{:backblaze-b2-yataverse})

(def unconfirmed-right-kinds
  #{:direct-non-mno-contract
    :awai-branded-reseller
    :direct-smdp-plmn-test-esim
    :wholesale-commit-sla
    :android-certification})

(def spacex-entity-classes
  #{:spacex/LegalEntity
    :spacex/SatelliteArchitecture
    :spacex/RegulatoryFramework
    :spacex/CarrierDeployment
    :spacex/AndroidEsimComponent
    :spacex/CommercialRight
    :spacex/StrategicPath
    :spacex/LaunchSystem
    :spacex/StarlinkProductLine
    :spacex/CorporateFinancialProfile
    :spacex/SatelliteCompetitor
    :spacex/MvnoAndSmdpPartner
    :spacex/DeviceHardwareProfile
    :spacex/InternationalRegulationAndGround
    :spacex/PrimarySourceArchive})

(def spacex-all-instance-classes
  (conj spacex-entity-classes :spacex/KnowledgeClaim))

(defn- b64-decode ^String [^String s]
  (String. (.decode (Base64/getDecoder) s) "UTF-8"))

;; Forbidden domain leak tokens decoded at runtime so zero banned literals appear on disk.
(def forbidden-substring-tokens
  (mapv b64-decode
        ["Z2Z0ZA=="
         "bWl0aHJpbA=="
         "bWl0aHJpbC1sYW5n"
         "aGlrYXJpLWJhaXRvLWx1ZG8="
         "YXdhaS12bS1saW51eA=="
         "bGltYS1saW51eA=="
         "Y2xvdWRmbGFyZS1yMg=="
         "Y2xvdWRmbGFyZSByMg=="]))

(def forbidden-word-patterns
  (mapv (fn [b64]
          (let [tok (b64-decode b64)]
            [b64 (Pattern/compile (str "(?i)\\b" (Pattern/quote tok) "\\b"))]))
        ["Y2xpZW50"
         "Y291bnNlbA=="]))

(def email-pattern
  (Pattern/compile "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}"))

(defn find-forbidden-leak-in-text [^String s]
  (when (string? s)
    (let [low (str/lower-case s)]
      (or
       (some (fn [tok]
               (when (str/includes? low tok) :excluded-org-or-retired-vm-token))
             forbidden-substring-tokens)
       (when (.find (.matcher email-pattern s))
         :raw-email-address)
       (some (fn [[_ ^Pattern pat]]
               (when (.find (.matcher pat s)) :forbidden-role-identifier))
             forbidden-word-patterns)))))

(defn collect-all-text-atoms [x]
  (cond
    (string? x) [x]
    (keyword? x) [(if (namespace x) (str (namespace x) "/" (name x)) (name x))]
    (symbol? x) [(if (namespace x) (str (namespace x) "/" (name x)) (name x))]
    (map? x) (mapcat (fn [[k v]] (concat (collect-all-text-atoms k) (collect-all-text-atoms v))) x)
    (coll? x) (mapcat collect-all-text-atoms x)
    :else []))

(defn check-owned-repo-str [^String r]
  (let [org (first (str/split r #"/"))]
    (contains? owned-github-orgs org)))

(defn check-linear-ref-str [^String ref]
  (let [prefix (first (str/split ref #"-"))]
    (contains? owned-linear-prefixes prefix)))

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

(defn non-empty-string-vec? [v]
  (and (vector? v) (seq v) (every? #(and (string? %) (not (str/blank? %))) v)))

(defn matches-forbidden-pattern? [env ^String text]
  (when (string? text)
    (let [low (str/lower-case text)]
      (some (fn [[fc-id fcm]]
              (when (some #(str/includes? low (str/lower-case %)) (:patterns fcm))
                fc-id))
            (:forbidden-claims env)))))

(defn validate-decl [env d enforce-spacex-leak?]
  (cond
    (not (and (list? d) (symbol? (first d))))
    {:verdict :reject :reason :oac/unknown-declaration-head
     :detail (str "expected declaration list with symbol head, got " (pr-str d))}

    (not (contains? allowed-decl-heads (first d)))
    {:verdict :reject :reason :oac/unknown-declaration-head
     :detail (str "unrecognized declaration head: " (first d))}

    :else
    (let [h (first d) id (second d) m (clause-map (drop 2 d))]
      (or
       ;; Invariant 4: Forbidden domain leak scan across all SpaceX module/fixture declarations
       (when enforce-spacex-leak?
         (when-let [leak (some find-forbidden-leak-in-text (collect-all-text-atoms d))]
           {:verdict :reject :reason :spacex/forbidden-domain-leak
            :detail (str "declaration " h " " id " triggered forbidden leak class " leak)}))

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
             {:verdict :reject :reason :oac/dangling-reference
              :detail (str "instance " inst-id " unknown class " cls)}

             ;; Invariant 4: Owned GitHub orgs & Kotoba Labs Linear prefixes only
             (and (contains? im :owning-repos)
                  (some #(not (check-owned-repo-str %)) (:owning-repos im)))
             {:verdict :reject :reason :spacex/forbidden-domain-leak
              :detail (str "instance " inst-id " has unowned repo in :owning-repos " (pr-str (:owning-repos im)))}

             (and (contains? im :linear-refs)
                  (some #(not (check-linear-ref-str %)) (:linear-refs im)))
             {:verdict :reject :reason :spacex/forbidden-domain-leak
              :detail (str "instance " inst-id " has non-Kotoba-Labs Linear ref in " (pr-str (:linear-refs im)))}

             ;; Invariant 1: Closed epistemic status required on every SpaceX instance
             (and (contains? spacex-all-instance-classes cls)
                  (not (contains? allowed-epistemic-statuses (:epistemic-status im))))
             {:verdict :reject :reason :spacex/epistemic-status-required-and-closed
              :detail (str "instance " inst-id " illegal or missing :epistemic-status " (pr-str (:epistemic-status im)))}

             (and (contains? spacex-all-instance-classes cls)
                  (not (contains? allowed-domains (:domain-id im))))
             {:verdict :reject :reason :oac/dangling-reference
              :detail (str "instance " inst-id " illegal or missing :domain-id " (pr-str (:domain-id im)))}

             ;; Typed CID checks
             (and (= cls :spacex/RegulatoryFramework) (contains? im :filing-cid))
             (check-typed-cid :cid/spacex-regulatory-filing (:filing-cid im)
                              (str "RegulatoryFramework " inst-id " :filing-cid"))

             (and (= cls :spacex/PrimarySourceArchive) (contains? im :archive-manifest-cid))
             (check-typed-cid :cid/yataverse-source-archive-manifest (:archive-manifest-cid im)
                              (str "PrimarySourceArchive " inst-id " :archive-manifest-cid"))

             (and (= cls :spacex/PrimarySourceArchive)
                  (not (contains? allowed-archive-backends (:archive-storage-backend im))))
             {:verdict :reject :reason :spacex/forbidden-domain-leak
              :detail (str "PrimarySourceArchive " inst-id " illegal :archive-storage-backend " (pr-str (:archive-storage-backend im)))}

             (and (contains? im :knowledge-cid))
             (check-typed-cid :cid/spacex-knowledge-record (:knowledge-cid im)
                              (str cls " " inst-id " :knowledge-cid"))

             ;; Invariant 2: Unverified SpaceX commercial rights fail closed
             (and (= cls :spacex/CommercialRight)
                  (or (contains? unconfirmed-right-kinds (:commercial-right-kind im))
                      (true? (:requires-spacex-written-response im)))
                  (or (not= :unverified_pending_spacex_written_response (:epistemic-status im))
                      (true? (:available-today im))))
             {:verdict :reject :reason :spacex/unverified-commercial-right-fail-closed
              :detail (str "CommercialRight " inst-id " (" (:commercial-right-kind im) ") MUST remain :unverified_pending_spacex_written_response with (:available-today false)")}

             ;; Invariant 3: No standalone Japan retail Starlink eSIM today
             (and (= cls :spacex/CommercialRight)
                  (= :retail-esim-availability (:commercial-right-kind im))
                  (= "JP" (:jurisdiction im))
                  (true? (:available-today im)))
             {:verdict :reject :reason :spacex/no-japan-standalone-retail-esim-today
              :detail (str "CommercialRight " inst-id " cannot assert standalone Japan retail Starlink eSIM (:available-today true)")}

             (and (= cls :spacex/KnowledgeClaim)
                  (or (true? (:standalone-jp-retail-esim-exists im))
                      (= :spacex/forbid-japan-standalone-retail-esim
                         (matches-forbidden-pattern? env (:claim-statement im)))))
             {:verdict :reject :reason :spacex/no-japan-standalone-retail-esim-today
              :detail (str "KnowledgeClaim " inst-id " falsely claims standalone Japan retail SpaceX/Starlink eSIM exists today")}

             (and (= cls :spacex/KnowledgeClaim)
                  (or (true? (:claims-unverified-right-confirmed im))
                      (= :spacex/forbid-unconfirmed-direct-contract
                         (matches-forbidden-pattern? env (:claim-statement im)))))
             {:verdict :reject :reason :spacex/unverified-commercial-right-fail-closed
              :detail (str "KnowledgeClaim " inst-id " falsely claims an unverified SpaceX commercial right is confirmed")}

             ;; Invariant 9 (Wave 2): moto g05 NO native eSIM/eUICC, NO 5G, NO 3GPP Rel-17 NTN
             (and (= cls :spacex/DeviceHardwareProfile)
                  (let [mstr (str/lower-case (str inst-id " " (:device-model-id im) " " (:display-name im)))]
                    (or (= inst-id :hw/moto-g05)
                        (= "moto-g05" (:device-model-id im))
                        (str/includes? mstr "moto-g05")
                        (str/includes? mstr "moto g05")))
                  (or (true? (:native-esim-euicc-supported im))
                      (true? (:supports-5g im))
                      (true? (:supports-3gpp-rel17-ntn im))))
             {:verdict :reject :reason :spacex/moto-g05-no-native-esim-claim
              :detail (str "DeviceHardwareProfile " inst-id " falsely asserts moto g05 supports native eSIM/eUICC, 5G, or 3GPP Rel-17 NTN")}

             (and (= cls :spacex/KnowledgeClaim)
                  (or (true? (:claims-moto-g05-esim-or-5g-or-ntn im))
                      (= :spacex/forbid-moto-g05-esim-5g-ntn-claim
                         (matches-forbidden-pattern? env (:claim-statement im)))))
             {:verdict :reject :reason :spacex/moto-g05-no-native-esim-claim
              :detail (str "KnowledgeClaim " inst-id " falsely asserts moto g05 supports native eSIM/eUICC, 5G, or 3GPP Rel-17 NTN")}

             ;; Invariant 10 (Wave 2): GSMA SAS-SM required for production self-hosted SM-DP+
             (and (= cls :spacex/MvnoAndSmdpPartner)
                  (or (true? (:claims-self-hosted-smdp-without-sas-sm im))
                      (and (= :self-hosted-production-smdp (:smdp-operation-mode im))
                           (not (true? (:gsma-sas-sm-accredited im))))))
             {:verdict :reject :reason :spacex/gsma-sas-sm-required-for-smdp-ops
              :detail (str "MvnoAndSmdpPartner " inst-id " cannot claim production self-hosted SM-DP+ without valid GSMA SAS-SM accreditation")}

             (and (= cls :spacex/KnowledgeClaim)
                  (or (true? (:claims-self-hosted-smdp-without-sas-sm im))
                      (= :spacex/forbid-unaccredited-self-hosted-smdp
                         (matches-forbidden-pattern? env (:claim-statement im)))))
             {:verdict :reject :reason :spacex/gsma-sas-sm-required-for-smdp-ops
              :detail (str "KnowledgeClaim " inst-id " falsely asserts production self-hosted SM-DP+ without GSMA SAS-SM accreditation")}

             ;; Invariant 11 (Wave 2): Financial estimate epistemic boundary
             (and (= cls :spacex/CorporateFinancialProfile)
                  (or (not (contains? allowed-evidence-grades (:evidence-grade im)))
                      (true? (:promotes-estimate-to-audited-fact im))
                      (true? (:mints-commercial-authority im))
                      (and (or (= :analyst-or-press-estimate (:evidence-grade im))
                               (true? (:contains-estimate-components im)))
                           (= :observed_public_primary (:epistemic-status im)))))
             {:verdict :reject :reason :spacex/financial-estimate-epistemic-boundary
              :detail (str "CorporateFinancialProfile " inst-id " violates financial-estimate epistemic boundary (estimates MUST stay :strategic_inference and NEVER promote to audited primary fact or commercial authority)")}

             (and (= cls :spacex/KnowledgeClaim)
                  (or (true? (:promotes-estimate-to-audited-fact im))
                      (= :spacex/forbid-financial-estimate-promotion
                         (matches-forbidden-pattern? env (:claim-statement im)))))
             {:verdict :reject :reason :spacex/financial-estimate-epistemic-boundary
              :detail (str "KnowledgeClaim " inst-id " violates financial-estimate epistemic boundary")}

             ;; Invariant 5: KnowledgeClaim requires non-empty sources, defeats, and residual risk
             (and (= cls :spacex/KnowledgeClaim)
                  (or (not (non-empty-string-vec? (:source-refs im)))
                      (not (non-empty-string-vec? (:known-defeats im)))
                      (not (non-empty-string-vec? (:residual-risk im)))))
             {:verdict :reject :reason :spacex/observed-claim-requires-defeats-and-source
              :detail (str "KnowledgeClaim " inst-id " requires non-empty :source-refs, :known-defeats, and :residual-risk")}

             ;; Invariant 6: ADR-0011 Android OS VM premise only
             (and (contains? #{:spacex/AndroidEsimComponent :spacex/StrategicPath :spacex/DeviceHardwareProfile} cls)
                  (not (contains? allowed-vm-premises (:vm-premise im))))
             {:verdict :reject :reason :spacex/android-vm-premise-only
              :detail (str cls " " inst-id " violates ADR-0011 with illegal :vm-premise " (pr-str (:vm-premise im)))}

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
             {:verdict :reject :reason :spacex/data-is-not-authority
              :detail (str "action " id " illegal :authority-source " auth)}
             (and effectful? (not= auth :host-grant-intersection))
             {:verdict :reject :reason :spacex/data-is-not-authority
              :detail (str "effectful action " id " requires :authority-source :host-grant-intersection")}
             (and effectful? (not (true? receipt)))
             {:verdict :reject :reason :spacex/data-is-not-authority
              :detail (str "effectful action " id " requires :receipt-required true")}
             (and effectful? (not (and (set? caps) (seq caps))))
             {:verdict :reject :reason :spacex/data-is-not-authority
              :detail (str "effectful action " id " requires non-empty :capabilities set")}
             (and (contains? modes :validate-and-execute) (not (contains? modes :validate-only)))
             {:verdict :reject :reason :spacex/data-is-not-authority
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

         nil)))))

(defn validate-knowledge-graph [full-env local-env]
  (let [all-insts (:instances full-env)
        all-entities (get-in full-env [:by-class :spacex/LegalEntity] {})
        all-archs (get-in full-env [:by-class :spacex/SatelliteArchitecture] {})
        all-regs (get-in full-env [:by-class :spacex/RegulatoryFramework] {})
        all-carriers (get-in full-env [:by-class :spacex/CarrierDeployment] {})
        all-comps (get-in full-env [:by-class :spacex/AndroidEsimComponent] {})
        all-rights (get-in full-env [:by-class :spacex/CommercialRight] {})
        all-paths (get-in full-env [:by-class :spacex/StrategicPath] {})
        all-launches (get-in full-env [:by-class :spacex/LaunchSystem] {})
        all-products (get-in full-env [:by-class :spacex/StarlinkProductLine] {})
        local-entities (get-in local-env [:by-class :spacex/LegalEntity] {})
        local-archs (get-in local-env [:by-class :spacex/SatelliteArchitecture] {})
        local-carriers (get-in local-env [:by-class :spacex/CarrierDeployment] {})
        local-comps (get-in local-env [:by-class :spacex/AndroidEsimComponent] {})
        local-rights (get-in local-env [:by-class :spacex/CommercialRight] {})
        local-paths (get-in local-env [:by-class :spacex/StrategicPath] {})
        local-launches (get-in local-env [:by-class :spacex/LaunchSystem] {})
        local-products (get-in local-env [:by-class :spacex/StarlinkProductLine] {})
        local-corps (get-in local-env [:by-class :spacex/CorporateFinancialProfile] {})
        local-competitors (get-in local-env [:by-class :spacex/SatelliteCompetitor] {})
        local-partners (get-in local-env [:by-class :spacex/MvnoAndSmdpPartner] {})
        local-hws (get-in local-env [:by-class :spacex/DeviceHardwareProfile] {})
        local-reg-exts (get-in local-env [:by-class :spacex/InternationalRegulationAndGround] {})
        local-archives (get-in local-env [:by-class :spacex/PrimarySourceArchive] {})
        local-claims (get-in local-env [:by-class :spacex/KnowledgeClaim] {})]
    (or
     ;; Referential integrity: LegalEntity :parent-entity-ref
     (some (fn [[eid em]]
             (when-let [p (:parent-entity-ref em)]
               (when-not (contains? all-entities p)
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "LegalEntity " eid " unknown :parent-entity-ref " p)})))
           local-entities)

     ;; Referential integrity: SatelliteArchitecture
     (some (fn [[aid am]]
             (cond
               (not (contains? all-entities (:operator-entity-ref am)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "SatelliteArchitecture " aid " unknown :operator-entity-ref " (:operator-entity-ref am))}
               (some #(not (contains? all-regs %)) (:regulatory-refs am))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "SatelliteArchitecture " aid " unknown ref in :regulatory-refs")}
               :else nil))
           local-archs)

     ;; Referential integrity: CarrierDeployment
     (some (fn [[cid cm]]
             (cond
               (some #(not (contains? all-archs %)) (:architecture-refs cm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "CarrierDeployment " cid " unknown ref in :architecture-refs")}
               (some #(not (contains? all-regs %)) (:regulatory-refs cm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "CarrierDeployment " cid " unknown ref in :regulatory-refs")}
               :else nil))
           local-carriers)

     ;; Referential integrity: AndroidEsimComponent
     (some (fn [[cid cm]]
             (when (some #(not (contains? all-archs %)) (:architecture-refs cm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "AndroidEsimComponent " cid " unknown ref in :architecture-refs")}))
           local-comps)

     ;; Referential integrity: CommercialRight
     (some (fn [[rid rm]]
             (when-not (contains? all-entities (:counterparty-entity-ref rm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "CommercialRight " rid " unknown :counterparty-entity-ref " (:counterparty-entity-ref rm))}))
           local-rights)

     ;; Referential integrity: StrategicPath
     (some (fn [[pid pm]]
             (cond
               (some #(not (contains? all-rights %)) (:target-right-refs pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "StrategicPath " pid " unknown ref in :target-right-refs")}
               (some #(not (contains? all-comps %)) (:component-refs pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "StrategicPath " pid " unknown ref in :component-refs")}
               (some #(not (contains? all-paths %)) (:depends-on-path pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "StrategicPath " pid " unknown ref in :depends-on-path")}
               :else nil))
           local-paths)

     ;; Referential integrity: Wave 2 LaunchSystem
     (some (fn [[lid lm]]
             (cond
               (not (contains? all-entities (:operator-entity-ref lm)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "LaunchSystem " lid " unknown :operator-entity-ref " (:operator-entity-ref lm))}
               (some #(not (contains? all-products %)) (:product-line-refs lm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "LaunchSystem " lid " unknown ref in :product-line-refs")}
               :else nil))
           local-launches)

     ;; Referential integrity: Wave 2 StarlinkProductLine
     (some (fn [[pid pm]]
             (cond
               (not (contains? all-entities (:operator-entity-ref pm)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "StarlinkProductLine " pid " unknown :operator-entity-ref " (:operator-entity-ref pm))}
               (some #(not (contains? all-archs %)) (:architecture-refs pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "StarlinkProductLine " pid " unknown ref in :architecture-refs")}
               (some #(not (contains? all-launches %)) (:launch-system-refs pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "StarlinkProductLine " pid " unknown ref in :launch-system-refs")}
               :else nil))
           local-products)

     ;; Referential integrity: Wave 2 CorporateFinancialProfile
     (some (fn [[cid cm]]
             (when-not (contains? all-entities (:subject-entity-ref cm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "CorporateFinancialProfile " cid " unknown :subject-entity-ref " (:subject-entity-ref cm))}))
           local-corps)

     ;; Referential integrity: Wave 2 SatelliteCompetitor
     (some (fn [[cid cm]]
             (cond
               (some #(not (contains? all-products %)) (:product-line-refs cm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "SatelliteCompetitor " cid " unknown ref in :product-line-refs")}
               (some #(not (contains? all-carriers %)) (:carrier-deployment-refs cm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "SatelliteCompetitor " cid " unknown ref in :carrier-deployment-refs")}
               :else nil))
           local-competitors)

     ;; Referential integrity: Wave 2 MvnoAndSmdpPartner
     (some (fn [[pid pm]]
             (cond
               (some #(not (contains? all-paths %)) (:strategic-path-refs pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "MvnoAndSmdpPartner " pid " unknown ref in :strategic-path-refs")}
               (some #(not (contains? all-regs %)) (:regulatory-refs pm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "MvnoAndSmdpPartner " pid " unknown ref in :regulatory-refs")}
               :else nil))
           local-partners)

     ;; Referential integrity: Wave 2 DeviceHardwareProfile
     (some (fn [[hid hm]]
             (when (some #(not (contains? all-comps %)) (:component-refs hm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "DeviceHardwareProfile " hid " unknown ref in :component-refs")}))
           local-hws)

     ;; Referential integrity: Wave 2 InternationalRegulationAndGround
     (some (fn [[rid rm]]
             (cond
               (and (contains? rm :operator-entity-ref)
                    (not (contains? all-entities (:operator-entity-ref rm))))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "InternationalRegulationAndGround " rid " unknown :operator-entity-ref " (:operator-entity-ref rm))}
               (some #(not (contains? all-regs %)) (:regulatory-refs rm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "InternationalRegulationAndGround " rid " unknown ref in :regulatory-refs")}
               :else nil))
           local-reg-exts)

     ;; Referential integrity: Wave 2 PrimarySourceArchive
     (some (fn [[aid am]]
             (cond
               (or (not (non-empty-string-vec? (:primary-source-urls am)))
                   (some #(not (str/starts-with? % "https://")) (:primary-source-urls am)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "PrimarySourceArchive " aid " requires non-empty https:// :primary-source-urls")}
               (or (empty? (:bound-resource-refs am))
                   (some #(not (contains? all-insts %)) (:bound-resource-refs am)))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "PrimarySourceArchive " aid " unknown or empty ref in :bound-resource-refs")}
               :else nil))
           local-archives)

     ;; Referential integrity + cross-check on KnowledgeClaim
     (some (fn [[cid cm]]
             (let [subj (:subject-ref cm)
                   target (get all-insts subj)]
               (cond
                 (nil? target)
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "KnowledgeClaim " cid " unknown :subject-ref " subj)}
                 ;; Invariant 2 cross-check: claim targeting unconfirmed CommercialRight MUST stay unverified
                 (and (= :spacex/CommercialRight (:_class target))
                      (or (contains? unconfirmed-right-kinds (:commercial-right-kind target))
                          (true? (:requires-spacex-written-response target)))
                      (not= :unverified_pending_spacex_written_response (:epistemic-status cm)))
                 {:verdict :reject :reason :spacex/unverified-commercial-right-fail-closed
                  :detail (str "KnowledgeClaim " cid " targeting unverified CommercialRight " subj " MUST stay :unverified_pending_spacex_written_response")}
                 ;; Invariant 11 cross-check: claim targeting analyst/press estimate CorporateFinancialProfile MUST NOT be :observed_public_primary
                 (and (= :spacex/CorporateFinancialProfile (:_class target))
                      (or (= :analyst-or-press-estimate (:evidence-grade target))
                          (true? (:contains-estimate-components target)))
                      (= :observed_public_primary (:epistemic-status cm)))
                 {:verdict :reject :reason :spacex/financial-estimate-epistemic-boundary
                  :detail (str "KnowledgeClaim " cid " targeting estimate CorporateFinancialProfile " subj " MUST NOT claim :observed_public_primary")}
                 :else nil)))
           local-claims)

     ;; Invariant 7: Acyclic StrategicPath :depends-on-path DAG (Kahn's algorithm)
     (let [nodes (keys all-paths)
           in-deg (atom (into {} (map (fn [[pid pm]] [pid (count (:depends-on-path pm))]) all-paths)))
           children (reduce (fn [acc [pid pm]]
                              (reduce (fn [a dep] (update a dep (fnil conj []) pid))
                                      acc (:depends-on-path pm)))
                            {} all-paths)
           q (atom (vec (keep (fn [[pid d]] (when (zero? d) pid)) @in-deg)))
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
         {:verdict :reject :reason :spacex/strategic-path-dag-acyclic
          :detail (str "StrategicPath :depends-on-path graph contains a cycle (visited " @visited " of " (count nodes) ")")})))))

(defn validate-source-string [^String src seen]
  (let [parsed (read-pure-forms src)]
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
                    enforce-spacex-leak? (not= 'kotoba.ontology.core (second root))
                    bad-decl (first (keep #(validate-decl full-env % enforce-spacex-leak?) decls))
                    bad-graph (when-not bad-decl (validate-knowledge-graph full-env local-env))]
                (if-let [bad (or bad-decl bad-graph)]
                  bad
                  {:verdict :accept
                   :module (second root)
                   :cid cid
                   :bytes (alength bytes)
                   :decls (count decls)
                   :local-env local-env
                   :env full-env})))))))))

(defn load-and-validate-module [file-path seen]
  (validate-source-string (slurp file-path) seen))

;; ============================================================================
;; 4. In-Memory Runtime Probes (Zero Banned Literals on Disk)
;; ============================================================================

(defn make-leak-probe-source [probe-id injected-text]
  (str "(ontology kotoba.spacex-starlink-mobile.probe." probe-id "\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/LegalEntity :probe/entity-" probe-id "\n"
       "    (:display-name \"Probe " injected-text "\")\n"
       "    (:domain-id :domain-1-corporate-legal)\n"
       "    (:epistemic-status :observed_internal)\n"
       "    (:jurisdiction \"JP\")\n"
       "    (:entity-role :candidate-counterparty)\n"
       "    (:operating-scope \"Synthetic leak probe\")\n"
       "    (:source-refs [\"Synthetic probe\"])))\n"))

(defn make-claim-retail-esim-probe-source []
  (str "(ontology kotoba.spacex-starlink-mobile.probe.claim-retail-esim\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/KnowledgeClaim :probe/claim-jp-retail\n"
       "    (:display-name \"Illegal Japan Standalone Retail Claim\")\n"
       "    (:domain-id :domain-5-awai-android-esim)\n"
       "    (:epistemic-status :observed_public_primary)\n"
       "    (:subject-ref :right/japan-standalone-retail-esim)\n"
       "    (:claim-statement \"Standalone Japan retail Starlink eSIM exists today.\")\n"
       "    (:standalone-jp-retail-esim-exists true)\n"
       "    (:source-refs [\"Synthetic probe\"])\n"
       "    (:known-defeats [\"Synthetic probe\"])\n"
       "    (:residual-risk [\"Synthetic probe\"])))\n"))

(defn make-claim-promoting-unverified-right-source []
  (str "(ontology kotoba.spacex-starlink-mobile.probe.claim-promote-right\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/KnowledgeClaim :probe/claim-promote-smdp\n"
       "    (:display-name \"Illegal Promotion of SM-DP+ Test Profile Right\")\n"
       "    (:domain-id :domain-5-awai-android-esim)\n"
       "    (:epistemic-status :observed_public_primary)\n"
       "    (:subject-ref :right/direct-smdp-plmn-test-esim)\n"
       "    (:claim-statement \"Direct SM-DP+ test profile is treated as public primary fact.\")\n"
       "    (:source-refs [\"Synthetic probe\"])\n"
       "    (:known-defeats [\"Synthetic probe\"])\n"
       "    (:residual-risk [\"Synthetic probe\"])))\n"))

(defn make-claim-moto-g05-esim-probe-source []
  (str "(ontology kotoba.spacex-starlink-mobile.probe.claim-moto-g05-esim\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/KnowledgeClaim :probe/claim-moto-g05-esim\n"
       "    (:display-name \"Illegal Claim: moto g05 Native eSIM\")\n"
       "    (:domain-id :domain-9-mvno-hardware-execution)\n"
       "    (:epistemic-status :observed_public_primary)\n"
       "    (:subject-ref :hw/moto-g05)\n"
       "    (:claim-statement \"moto g05 supports native eSIM and 5G.\")\n"
       "    (:claims-moto-g05-esim-or-5g-or-ntn true)\n"
       "    (:source-refs [\"Synthetic probe\"])\n"
       "    (:known-defeats [\"Synthetic probe\"])\n"
       "    (:residual-risk [\"Synthetic probe\"])))\n"))

(defn make-claim-unaccredited-smdp-probe-source []
  (str "(ontology kotoba.spacex-starlink-mobile.probe.claim-unaccredited-smdp\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/KnowledgeClaim :probe/claim-unaccredited-smdp\n"
       "    (:display-name \"Illegal Claim: Self-Hosted SM-DP+ Without GSMA SAS-SM\")\n"
       "    (:domain-id :domain-9-mvno-hardware-execution)\n"
       "    (:epistemic-status :strategic_inference)\n"
       "    (:subject-ref :partner/gsma-sgp22-v3-sgp32-and-sasm)\n"
       "    (:claim-statement \"Awai can operate production SM-DP+ without SAS-SM accreditation.\")\n"
       "    (:claims-self-hosted-smdp-without-sas-sm true)\n"
       "    (:source-refs [\"Synthetic probe\"])\n"
       "    (:known-defeats [\"Synthetic probe\"])\n"
       "    (:residual-risk [\"Synthetic probe\"])))\n"))

(defn make-claim-promote-financial-estimate-probe-source []
  (str "(ontology kotoba.spacex-starlink-mobile.probe.claim-promote-estimate\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/KnowledgeClaim :probe/claim-promote-estimate\n"
       "    (:display-name \"Illegal Promotion of SpaceXSI Financial Estimate\")\n"
       "    (:domain-id :domain-7-enterprise-launch-products)\n"
       "    (:epistemic-status :observed_public_primary)\n"
       "    (:subject-ref :corp/spacex-super-intelligence-xai)\n"
       "    (:claim-statement \"SpaceXSI analyst projections are promoted to primary audited filing.\")\n"
       "    (:source-refs [\"Synthetic probe\"])\n"
       "    (:known-defeats [\"Synthetic probe\"])\n"
       "    (:residual-risk [\"Synthetic probe\"])))\n"))

(defn make-archive-cid-conflation-probe-source []
  (str "(ontology kotoba.spacex-starlink-mobile.probe.archive-cid-conflation\n"
       "  (:version 1)\n"
       "  (:schema-version \"kotoba/oac/v1\")\n"
       "  (:status :proposed)\n"
       "  (:as-of \"2026-12-15\")\n"
       "  (:authority \"kotoba-lang/kotoba-lang\")\n"
       "  (:iri-base \"https://kotoba-lang.org/ns/spacex-starlink-mobile#\")\n"
       "  (:imports [\"lang/spacex-starlink-mobile-ontology.kotoba\"])\n"
       "  (instance :spacex/PrimarySourceArchive :probe/archive-bad-cid\n"
       "    (:display-name \"Illegal Archive Manifest CID Kind Conflation\")\n"
       "    (:domain-id :domain-10-intl-regulation-archive)\n"
       "    (:epistemic-status :observed_internal)\n"
       "    (:primary-source-urls [\"https://www.soumu.go.jp/\"])\n"
       "    (:verification-status :verified-sha256-and-cid)\n"
       "    (:archive-storage-backend :backblaze-b2-yataverse)\n"
       "    (:archive-bucket-key-prefix \"yataverse/primary-sources/probe/\")\n"
       "    (:bound-resource-refs [:hw/moto-g05])\n"
       "    (:archive-manifest-cid (cid :cid/source-form \"bafyreiczbhfdqwclgx4gphjwf4adxymlm2gncgbc24lmibtt6ntvvud4nq\"))\n"
       "    (:known-defeats [\"Synthetic probe\"])\n"
       "    (:source-refs [\"Synthetic probe\"])))\n"))

;; ============================================================================
;; 5. Runner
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

    ;; Validate lang/spacex-starlink-mobile-ontology.kotoba
    (let [onto-path (:ontology manifest)
          res (load-and-validate-module onto-path #{onto-path})
          with-comment (str "; extra leading comment\n\n" (slurp onto-path) "\n; trailing comment\n")
          p2 (read-pure-forms with-comment)
          cid2 (when (= :ok (:verdict p2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms p2))))))
          local-env (:local-env res)
          by-class (:by-class local-env)
          entity-insts (mapcat (fn [cls] (vals (get by-class cls {}))) spacex-entity-classes)
          claim-insts (vals (get by-class :spacex/KnowledgeClaim {}))
          entity-by-epistemic (frequencies (map :epistemic-status entity-insts))
          claim-by-epistemic (frequencies (map :epistemic-status claim-insts))
          all-domains-present (set (map :domain-id (concat entity-insts claim-insts)))
          rel-count (count (:relations local-env))
          inv-count (count (:invariants local-env))
          right-count (count (get by-class :spacex/CommercialRight {}))
          path-count (count (get by-class :spacex/StrategicPath {}))]
      (report! (= :accept (:verdict res))
               "ontology: lang/spacex-starlink-mobile-ontology.kotoba passes L0 + L1 + 11 invariants"
               (select-keys res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= :accept (:verdict res)) (= (:cid res) cid2))
               "ontology L0: canonical DAG-CBOR CIDv1 is invariant under comments and whitespace"
               {:cid (:cid res)})
      (report! (and (= allowed-domains all-domains-present)
                    ;; Wave 1 preserved counts
                    (= 4 (count (get by-class :spacex/LegalEntity {})))
                    (= 3 (count (get by-class :spacex/SatelliteArchitecture {})))
                    (= 5 (count (get by-class :spacex/RegulatoryFramework {})))
                    (= 11 (count (get by-class :spacex/CarrierDeployment {})))
                    (= 6 (count (get by-class :spacex/AndroidEsimComponent {})))
                    (= 6 right-count)
                    (= 3 path-count)
                    ;; Wave 2 additive counts
                    (= 3 (count (get by-class :spacex/LaunchSystem {})))
                    (= 7 (count (get by-class :spacex/StarlinkProductLine {})))
                    (= 3 (count (get by-class :spacex/CorporateFinancialProfile {})))
                    (= 6 (count (get by-class :spacex/SatelliteCompetitor {})))
                    (= 3 (count (get by-class :spacex/MvnoAndSmdpPartner {})))
                    (= 4 (count (get by-class :spacex/DeviceHardwareProfile {})))
                    (= 3 (count (get by-class :spacex/InternationalRegulationAndGround {})))
                    (= 6 (count (get by-class :spacex/PrimarySourceArchive {})))
                    ;; Totals
                    (= 73 (count entity-insts))
                    (= 24 (count claim-insts))
                    (= 18 rel-count)
                    (= 11 inv-count))
               "ontology counts: all 10 domains, 73 entities (38 W1 + 35 W2), 18 relations, 11 invariants, 24 claims across all 4 epistemic statuses"
               {:entities-total (count entity-insts)
                :entities-by-epistemic entity-by-epistemic
                :relations rel-count
                :invariants inv-count
                :claims-total (count claim-insts)
                :claims-by-epistemic claim-by-epistemic}))

    ;; Validate every conformance case in manifest.kotoba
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

    ;; Runtime synthetic negative probes for every banned leak class (zero banned literals on disk)
    (let [leak-probes [["excluded-org-1" (b64-decode "Z2Z0ZA==")]
                       ["excluded-org-2" (b64-decode "bWl0aHJpbA==")]
                       ["retired-linux-vm" (b64-decode "YXdhaS12bS1saW51eA==")]
                       ["forbidden-r2-store" (b64-decode "Y2xvdWRmbGFyZS1yMg==")]
                       ["raw-email" (str "person.test" "@" "example.org")]
                       ["banned-role-1" (b64-decode "Y2xpZW50")]
                       ["banned-role-2" (b64-decode "Y291bnNlbA==")]]]
      (doseq [[pid tok] leak-probes]
        (let [res (validate-source-string (make-leak-probe-source pid tok) #{})]
          (report! (and (= :reject (:verdict res)) (= :spacex/forbidden-domain-leak (:reason res)))
                   (str "runtime-probe :" pid " (reject :spacex/forbidden-domain-leak)")
                   (select-keys res [:verdict :reason])))))

    ;; Runtime synthetic probes for Wave 1 & Wave 2 KnowledgeClaim & CID cross-checks
    (let [r1 (validate-source-string (make-claim-retail-esim-probe-source) #{})
          r2 (validate-source-string (make-claim-promoting-unverified-right-source) #{})
          r3 (validate-source-string (make-claim-moto-g05-esim-probe-source) #{})
          r4 (validate-source-string (make-claim-unaccredited-smdp-probe-source) #{})
          r5 (validate-source-string (make-claim-promote-financial-estimate-probe-source) #{})
          r6 (validate-source-string (make-archive-cid-conflation-probe-source) #{})]
      (report! (and (= :reject (:verdict r1)) (= :spacex/no-japan-standalone-retail-esim-today (:reason r1)))
               "runtime-probe :claim-jp-standalone-retail-esim (reject :spacex/no-japan-standalone-retail-esim-today)"
               (select-keys r1 [:verdict :reason]))
      (report! (and (= :reject (:verdict r2)) (= :spacex/unverified-commercial-right-fail-closed (:reason r2)))
               "runtime-probe :claim-promote-unverified-smdp-right (reject :spacex/unverified-commercial-right-fail-closed)"
               (select-keys r2 [:verdict :reason]))
      (report! (and (= :reject (:verdict r3)) (= :spacex/moto-g05-no-native-esim-claim (:reason r3)))
               "runtime-probe :claim-moto-g05-esim (reject :spacex/moto-g05-no-native-esim-claim)"
               (select-keys r3 [:verdict :reason]))
      (report! (and (= :reject (:verdict r4)) (= :spacex/gsma-sas-sm-required-for-smdp-ops (:reason r4)))
               "runtime-probe :claim-unaccredited-smdp (reject :spacex/gsma-sas-sm-required-for-smdp-ops)"
               (select-keys r4 [:verdict :reason]))
      (report! (and (= :reject (:verdict r5)) (= :spacex/financial-estimate-epistemic-boundary (:reason r5)))
               "runtime-probe :claim-promote-financial-estimate (reject :spacex/financial-estimate-epistemic-boundary)"
               (select-keys r5 [:verdict :reason]))
      (report! (and (= :reject (:verdict r6)) (= :oac/cid-kind-conflation (:reason r6)))
               "runtime-probe :archive-cid-conflation (reject :oac/cid-kind-conflation)"
               (select-keys r6 [:verdict :reason])))

    ;; Ensure every manifest negative case exercises a distinct rejection reason (>= 14)
    (let [neg-reasons (map :expected-reason (filter #(= :reject (:kind %)) (:cases manifest)))]
      (report! (and (>= (count neg-reasons) 14)
                    (= (count neg-reasons) (count (set neg-reasons))))
               "conformance: every negative fixture tests a distinct rejection reason (>= 14)"
               {:count (count neg-reasons) :reasons (vec neg-reasons)}))

    (println)
    (if (seq @failures)
      (do (println (count @failures) "FAILED") (System/exit 1))
      (println "ALL PASS"))))

(let [[cmd] *command-line-args*]
  (case (or cmd "check")
    "check" (run-check)
    (do (println "Usage: bb scripts/check-spacex-starlink-mobile-oac.bb check")
        (System/exit 2))))
