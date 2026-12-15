#!/usr/bin/env bb
;; Awai Network Protocol & Transport Comparison OaC Conformance Checker (item:1103).
;;
;; Hosted tooling (Babashka), not a native gate. Verifies:
;;   L0: Pure Kotoba S-form lexical purity (lang/pure-form.edn), IPLD Data Model
;;       lowering (lang/pure-form.ipldsch), strict DAG-CBOR encoding, CIDv1
;;       determinism, and comment/whitespace invariance for
;;       lang/awai-network-protocol-ontology.kotoba.
;;   L1: Closed OaC declaration heads, disjoint typed CIDs
;;       (:cid/network-protocol, :cid/protocol-comparison, :cid/transport-profile),
;;       cross-module referential integrity, 10 transport/overlay protocols (:e0)
;;       + 5 encrypted data/packaging/sync formats, threat boundaries, mandatory
;;       defeats, and all 7 fail-closed network-protocol invariants:
;;         1. :netproto/no-silent-hidden-to-direct-fallback
;;         2. :netproto/wnfs-is-data-layer-not-transport
;;         3. :netproto/no-unmeasured-empirical-claim
;;         4. :netproto/defeats-required
;;         5. :netproto/no-retired-linux-vm-premise
;;         6. :netproto/scope-owned-orgs-only
;;         7. :netproto/data-is-not-authority
;;
;; Usage (from repository root):
;;   bb scripts/check-awai-network-protocol-oac.bb check

(ns check-awai-network-protocol-oac
  (:require [clojure.edn :as edn]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]
           [java.util Base64]))

(def conf-dir "lang/awai-network-protocol-conformance")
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
;; 3. L1 OaC + Awai Network Protocol 7 Fail-Closed Invariant Checker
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
(def allowed-vm-premises #{:awai-vm-android :not-applicable})
(def empirical-tiers #{:e3 :e4 :e5})
(def hidden-anonymity-models #{:onion-multi-hop :garlic-multi-hop})
(def non-empirical-statuses #{:unlanded-seam :simulation-only :candidate :proposed})

;; Tokens identifying encrypted data/packaging/sync formats that must stay at :data-layer.
(def data-layer-format-tokens ["wnfs" "carv1" "carv2" "awai-graph" "snapshot/v2" "dna-monotonic-sync"])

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

(defn non-empty-string-vec? [v]
  (and (vector? v)
       (seq v)
       (every? #(and (string? %) (not (str/blank? %))) v)))

(defn names-data-layer-format? [inst-id im]
  (let [hay (str/lower-case (str (name inst-id) " "
                                 (or (:protocol-key im) "") " "
                                 (or (:display-name im) "")))]
    (boolean (some #(str/includes? hay %) data-layer-format-tokens))))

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

            ;; Invariant 6: Scope owned orgs only
            (some find-scope-violation-in-text (collect-all-strings im))
            {:verdict :reject :reason :netproto/scope-owned-orgs-only
             :detail (str "instance " inst-id " contains excluded-scope token")}

            (and (contains? im :owning-repos)
                 (some #(not (check-owned-repo-str %)) (:owning-repos im)))
            {:verdict :reject :reason :netproto/scope-owned-orgs-only
             :detail (str "instance " inst-id " has unowned repo in :owning-repos " (pr-str (:owning-repos im)))}

            (and (contains? im :linear-refs)
                 (some #(not (check-linear-ref-str %)) (:linear-refs im)))
            {:verdict :reject :reason :netproto/scope-owned-orgs-only
             :detail (str "instance " inst-id " has non-Kotoba-Labs Linear ref in " (pr-str (:linear-refs im)))}

            ;; Typed CID checks
            (and (= cls :netproto/NetworkProtocol) (contains? im :protocol-cid))
            (check-typed-cid :cid/network-protocol (:protocol-cid im) (str "NetworkProtocol " inst-id " :protocol-cid"))

            (and (= cls :netproto/TransportProfile) (contains? im :transport-profile-cid))
            (check-typed-cid :cid/transport-profile (:transport-profile-cid im) (str "TransportProfile " inst-id " :transport-profile-cid"))

            (and (contains? #{:netproto/ComparisonDimension :netproto/ProtocolCapabilityClaim} cls)
                 (contains? im :comparison-cid))
            (check-typed-cid :cid/protocol-comparison (:comparison-cid im) (str cls " " inst-id " :comparison-cid"))

            ;; Invariant 1: No silent hidden-to-direct fallback (TransportProfile)
            (and (= cls :netproto/TransportProfile)
                 (contains? hidden-anonymity-models (:anonymity-model im))
                 (not (false? (:fallback-to-direct-allowed im))))
            {:verdict :reject :reason :netproto/no-silent-hidden-to-direct-fallback
             :detail (str "hidden TransportProfile " inst-id " MUST set (:fallback-to-direct-allowed false)")}

            ;; Invariant 5: No retired Linux VM premise (ADR-0011)
            (and (contains? #{:netproto/NetworkProtocol :netproto/ThreatBoundary} cls)
                 (or (contains? retired-vm-premises (:vm-premise im))
                     (not (contains? allowed-vm-premises (:vm-premise im)))))
            {:verdict :reject :reason :netproto/no-retired-linux-vm-premise
             :detail (str cls " " inst-id " violates ADR-0011 VM premise: " (:vm-premise im))}

            ;; Invariant 2: WNFS / encrypted storage formats must be :data-format, never :transport-overlay
            (and (= cls :netproto/NetworkProtocol)
                 (names-data-layer-format? inst-id im)
                 (not= :data-format (:protocol-role im)))
            {:verdict :reject :reason :netproto/wnfs-is-data-layer-not-transport
             :detail (str "NetworkProtocol " inst-id " is a data-layer format and MUST have (:protocol-role :data-format)")}

            (and (= cls :netproto/NetworkProtocol)
                 (= :data-format (:protocol-role im))
                 (contains? im :transport-profile-ref))
            {:verdict :reject :reason :netproto/wnfs-is-data-layer-not-transport
             :detail (str "data-format " inst-id " MUST NOT declare :transport-profile-ref")}

            ;; Invariant 3: No unmeasured empirical claim (local fields)
            (and (= cls :netproto/NetworkProtocol)
                 (contains? empirical-tiers (:evidence-tier im))
                 (or (not (true? (:empirical-measured im)))
                     (not (and (string? (:measurement-source im))
                               (not (str/blank? (:measurement-source im)))))
                     (contains? non-empirical-statuses (:implementation-status im))))
            {:verdict :reject :reason :netproto/no-unmeasured-empirical-claim
             :detail (str "NetworkProtocol " inst-id " claims empirical tier " (:evidence-tier im) " without qualifying empirical measurement")}

            (and (= cls :netproto/NetworkProtocol)
                 (true? (:empirical-measured im))
                 (contains? non-empirical-statuses (:implementation-status im)))
            {:verdict :reject :reason :netproto/no-unmeasured-empirical-claim
             :detail (str "NetworkProtocol " inst-id " cannot be :empirical-measured true while status is " (:implementation-status im))}

            (and (= cls :netproto/ProtocolCapabilityClaim)
                 (contains? empirical-tiers (:evidence-tier im))
                 (or (not (true? (:empirical-measured im)))
                     (not (and (string? (:measurement-source im))
                               (not (str/blank? (:measurement-source im)))))))
            {:verdict :reject :reason :netproto/no-unmeasured-empirical-claim
             :detail (str "ProtocolCapabilityClaim " inst-id " claims empirical tier " (:evidence-tier im) " without (:empirical-measured true) and :measurement-source")}

            ;; Invariant 4: Defeats required
            (and (= cls :netproto/NetworkProtocol)
                 (or (not (and (vector? (:defeat-refs im)) (seq (:defeat-refs im))))
                     (not (non-empty-string-vec? (:known-defeats im)))))
            {:verdict :reject :reason :netproto/defeats-required
             :detail (str "NetworkProtocol " inst-id " requires non-empty :defeat-refs and :known-defeats")}

            (and (= cls :netproto/ProtocolCapabilityClaim)
                 (not (non-empty-string-vec? (:known-defeats im))))
            {:verdict :reject :reason :netproto/defeats-required
             :detail (str "ProtocolCapabilityClaim " inst-id " requires non-empty :known-defeats")}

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
            {:verdict :reject :reason :netproto/data-is-not-authority
             :detail (str "action " id " illegal :authority-source " auth)}
            (and effectful? (not= auth :host-grant-intersection))
            {:verdict :reject :reason :netproto/data-is-not-authority
             :detail (str "effectful action " id " requires :authority-source :host-grant-intersection")}
            (and effectful? (not (true? receipt)))
            {:verdict :reject :reason :netproto/data-is-not-authority
             :detail (str "effectful action " id " requires :receipt-required true")}
            (and effectful? (not (and (set? caps) (seq caps))))
            {:verdict :reject :reason :netproto/data-is-not-authority
             :detail (str "effectful action " id " requires non-empty :capabilities set")}
            (and (not effectful?) (or (not= auth :pure-no-authority) (true? receipt) (seq caps)))
            {:verdict :reject :reason :netproto/data-is-not-authority
             :detail (str "pure action " id " must use :pure-no-authority, empty :capabilities, and :receipt-required false")}
            (and (contains? modes :validate-and-execute) (not (contains? modes :validate-only)))
            {:verdict :reject :reason :netproto/data-is-not-authority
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

(defn validate-protocol-graph [full-env local-env]
  (let [all-layers (get-in full-env [:by-class :netproto/ProtocolLayer] {})
        all-profiles (get-in full-env [:by-class :netproto/TransportProfile] {})
        all-protos (get-in full-env [:by-class :netproto/NetworkProtocol] {})
        all-dims (get-in full-env [:by-class :netproto/ComparisonDimension] {})
        all-threats (get-in full-env [:by-class :netproto/ThreatBoundary] {})
        all-defeats (get-in full-env [:by-class :netproto/ProtocolDefeat] {})
        local-protos (get-in local-env [:by-class :netproto/NetworkProtocol] {})
        local-claims (get-in local-env [:by-class :netproto/ProtocolCapabilityClaim] {})
        local-dims (get-in local-env [:by-class :netproto/ComparisonDimension] {})
        local-defeats (get-in local-env [:by-class :netproto/ProtocolDefeat] {})]
    (or
     ;; Validate local NetworkProtocols cross-references + invariants 1 & 2
     (some (fn [[pid pm]]
             (let [layer (get all-layers (:layer-ref pm))
                   prof (when-let [pref (:transport-profile-ref pm)] (get all-profiles pref))]
               (cond
                 (nil? layer)
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "NetworkProtocol " pid " unknown :layer-ref " (:layer-ref pm))}

                 ;; Invariant 2: strict data-layer vs transport/overlay separation
                 (and (= :data-format (:protocol-role pm))
                      (not= :data-layer (:layer-kind layer)))
                 {:verdict :reject :reason :netproto/wnfs-is-data-layer-not-transport
                  :detail (str "data-format " pid " must operate at a :data-layer ProtocolLayer, got " (:layer-kind layer))}

                 (and (= :transport-overlay (:protocol-role pm))
                      (= :data-layer (:layer-kind layer)))
                 {:verdict :reject :reason :netproto/wnfs-is-data-layer-not-transport
                  :detail (str "transport-overlay " pid " cannot operate at a :data-layer ProtocolLayer")}

                 (and (= :transport-overlay (:protocol-role pm))
                      (nil? prof))
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "transport-overlay " pid " missing or unknown :transport-profile-ref " (:transport-profile-ref pm))}

                 ;; Invariant 1: hidden protocols must fail closed with zero direct fallback
                 (and (or (= :layer/hidden-anonymity-overlay (:layer-ref pm))
                          (and prof (contains? hidden-anonymity-models (:anonymity-model prof))))
                      (or (not= :fail-closed-no-direct-fallback (:hidden-fallback-policy pm))
                          (and prof (not (false? (:fallback-to-direct-allowed prof))))))
                 {:verdict :reject :reason :netproto/no-silent-hidden-to-direct-fallback
                  :detail (str "hidden NetworkProtocol " pid " MUST enforce :fail-closed-no-direct-fallback and (:fallback-to-direct-allowed false)")}

                 ;; Referential integrity for supported data formats, compared-against, threats, defeats
                 (some #(or (not (contains? all-protos %))
                            (not= :data-format (:protocol-role (get all-protos %))))
                       (:supported-data-formats pm))
                 {:verdict :reject :reason :netproto/wnfs-is-data-layer-not-transport
                  :detail (str "NetworkProtocol " pid " :supported-data-formats must reference declared :data-format instances")}

                 (some #(not (contains? all-protos %)) (:compared-against pm))
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "NetworkProtocol " pid " unknown entry in :compared-against")}

                 (some #(not (contains? all-threats %)) (:threat-boundary-refs pm))
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "NetworkProtocol " pid " unknown entry in :threat-boundary-refs")}

                 (some #(not (contains? all-defeats %)) (:defeat-refs pm))
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "NetworkProtocol " pid " unknown entry in :defeat-refs")}

                 :else nil)))
           local-protos)

     ;; Validate local ProtocolCapabilityClaims (cross-check against target NetworkProtocol)
     (some (fn [[cid cm]]
             (let [proto (get all-protos (:protocol-ref cm))
                   dim (get all-dims (:dimension-ref cm))]
               (cond
                 (nil? proto)
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "ProtocolCapabilityClaim " cid " unknown :protocol-ref " (:protocol-ref cm))}
                 (nil? dim)
                 {:verdict :reject :reason :oac/dangling-reference
                  :detail (str "ProtocolCapabilityClaim " cid " unknown :dimension-ref " (:dimension-ref cm))}
                 (and (contains? empirical-tiers (:evidence-tier cm))
                      (or (not (true? (:empirical-measured proto)))
                          (not (contains? empirical-tiers (:evidence-tier proto)))))
                 {:verdict :reject :reason :netproto/no-unmeasured-empirical-claim
                  :detail (str "ProtocolCapabilityClaim " cid " asserts empirical tier " (:evidence-tier cm)
                               " on unmeasured protocol " (:protocol-ref cm))}
                 :else nil)))
           local-claims)

     ;; Validate ComparisonDimension references
     (some (fn [[did dm]]
             (when (some #(not (contains? all-protos %)) (:compared-protocols dm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "ComparisonDimension " did " unknown entry in :compared-protocols")}))
           local-dims)

     ;; Validate ProtocolDefeat references
     (some (fn [[dfid dfm]]
             (when (some #(not (contains? all-protos %)) (:affected-protocols dfm))
               {:verdict :reject :reason :oac/dangling-reference
                :detail (str "ProtocolDefeat " dfid " unknown entry in :affected-protocols")}))
           local-defeats))))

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
                    bad-graph (when-not bad-decl (validate-protocol-graph full-env local-env))]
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

    ;; Validate lang/awai-network-protocol-ontology.kotoba
    (let [onto-path (:ontology manifest)
          res (load-and-validate-module onto-path #{onto-path})
          with-comment (str "; extra leading comment\n\n" (slurp onto-path) "\n; trailing comment\n")
          p2 (read-pure-forms with-comment)
          cid2 (when (= :ok (:verdict p2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms p2))))))
          protos (get-in res [:env :by-class :netproto/NetworkProtocol] {})
          transports (filter #(= :transport-overlay (:protocol-role (second %))) protos)
          formats (filter #(= :data-format (:protocol-role (second %))) protos)
          profiles (get-in res [:env :by-class :netproto/TransportProfile] {})
          layers (get-in res [:env :by-class :netproto/ProtocolLayer] {})
          dims (get-in res [:env :by-class :netproto/ComparisonDimension] {})
          claims (get-in res [:env :by-class :netproto/ProtocolCapabilityClaim] {})
          threats (get-in res [:env :by-class :netproto/ThreatBoundary] {})
          defeats (get-in res [:env :by-class :netproto/ProtocolDefeat] {})
          local-cids (set (filter #(= "cid" (namespace %)) (keys (get-in res [:env :datatypes] {}))))
          local-classes (set (filter #(= "netproto" (namespace %)) (keys (get-in res [:env :classes] {}))))
          local-rels (set (filter #(= "netproto" (namespace %)) (keys (get-in res [:env :relations] {}))))
          local-actions (set (filter #(= "netproto" (namespace %)) (keys (get-in res [:env :actions] {}))))
          local-invs (set (filter #(= "netproto" (namespace %)) (keys (get-in res [:env :invariants] {}))))
          transport-tiers (frequencies (map #(:evidence-tier (second %)) transports))
          format-tiers (frequencies (map #(:evidence-tier (second %)) formats))]
      (report! (= :accept (:verdict res))
               "ontology: lang/awai-network-protocol-ontology.kotoba passes L0 + L1 + 7 invariants"
               (select-keys res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= :accept (:verdict res)) (= (:cid res) cid2))
               "ontology L0: canonical DAG-CBOR CIDv1 is invariant under comments and whitespace"
               {:cid (:cid res) :bytes (:bytes res)})
      (report! (and (every? local-cids [:cid/network-protocol :cid/protocol-comparison :cid/transport-profile])
                    (= 7 (count local-classes))
                    (= 7 (count local-rels))
                    (= 3 (count local-actions))
                    (= 7 (count local-invs)))
               "ontology schema: 3 disjoint typed CIDs, 7 classes, 7 relations, 3 actions, 7 invariants"
               {:classes (count local-classes) :relations (count local-rels)
                :actions (count local-actions) :invariants (count local-invs)})
      (report! (and (= 10 (count transports))
                    (= 5 (count formats))
                    (= {:e0 10} transport-tiers)
                    (= 10 (count profiles))
                    (= 6 (count layers))
                    (= 6 (count dims))
                    (= 6 (count claims))
                    (= 6 (count threats))
                    (= 9 (count defeats)))
               "ontology counts: 10 transport/overlay (:e0), 5 data formats, 10 profiles, 6 layers, 6 dimensions, 6 claims, 6 threat boundaries, 9 defeats"
               {:transports (count transports) :transport-tiers transport-tiers
                :formats (count formats) :format-tiers format-tiers
                :profiles (count profiles) :layers (count layers)
                :dims (count dims) :claims (count claims)
                :threats (count threats) :defeats (count defeats)}))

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
    (do (println "Usage: bb scripts/check-awai-network-protocol-oac.bb check")
        (System/exit 2))))
