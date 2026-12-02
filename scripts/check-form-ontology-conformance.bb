#!/usr/bin/env bb
;; KOTOBA-985 conformance checker for lang/form-ontology-conformance/.
;;
;; Hosted tooling (Babashka), not a native gate: it orchestrates and checks the
;; design-draft fixtures of a proposal. It is not part of any native compile,
;; build, packaging or runtime closure, no native result falls back to it, and
;; passing it is not native qualification of a projection, query or verifier.
;; The reference algorithms below exist so the fixtures are executable; the
;; owning implementation is still unassigned (lang/form-ontology.edn
;; :implementation-scope).
;;
;; Usage (from the repository root):
;;   bb scripts/check-form-ontology-conformance.bb gen     ; rewrite blocks.edn
;;   bb scripts/check-form-ontology-conformance.bb check   ; run every case
;;   bb scripts/check-form-ontology-conformance.bb export DIR
;;       ; write <cid>.dag-cbor and <cid>.dag-json per block for an
;;       ; independent encoder cross-check (see the evidence file)

(ns check-form-ontology-conformance
  (:require [clojure.edn :as edn]
            [clojure.java.io :as io]
            [clojure.string :as str]
            [clojure.pprint :as pp])
  (:import [java.security MessageDigest]
           [java.io ByteArrayOutputStream]))

(def dir "lang/form-ontology-conformance")
(defn path [& xs] (str/join "/" (cons dir xs)))
(defn read-edn [p] (edn/read-string (slurp p)))

;; ------------------------------------------------------------ base32 / CID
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

(def dag-cbor-cid-prefix (byte-array [0x01 0x71 0x12 0x20])) ; CIDv1 dag-cbor sha2-256/32

(defn cid-bytes-of [^bytes block]
  (byte-array (concat dag-cbor-cid-prefix (sha256 block))))

(defn cid-of [^bytes block] (str "b" (base32 (cid-bytes-of block))))

(defn cid->bytes [^String cid]
  (when-not (str/starts-with? cid "b")
    (throw (ex-info "only base32 multibase" {:reason :cid/unsupported-multibase :cid cid})))
  (unbase32 (subs cid 1)))

(defn hex [^bytes bs] (apply str (map #(format "%02x" (bit-and % 0xff)) bs)))
(defn unhex [^String s]
  (byte-array (map #(unchecked-byte (Integer/parseInt (apply str %) 16)) (partition 2 s))))

;; ------------------------------------------------------------ DAG-CBOR
(defn link? [v] (and (map? v) (= 1 (count v)) (string? (get v "/"))))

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
  ;; DAG-CBOR: shorter encoded key first, then bytewise.
  (let [ba (utf8 a) bb (utf8 b)]
    (if (not= (alength ba) (alength bb))
      (compare (alength ba) (alength bb))
      (compare (vec (map #(bit-and % 0xff) ba)) (vec (map #(bit-and % 0xff) bb))))))

(defn- enc [^ByteArrayOutputStream out v]
  (cond
    (nil? v) (.write out 0xf6)
    (true? v) (.write out 0xf5)
    (false? v) (.write out 0xf4)
    (integer? v) (if (neg? v) (head out 1 (- -1 v)) (head out 0 v))
    (string? v) (let [b (utf8 v)] (head out 3 (alength b)) (.write out b 0 (alength b)))
    (link? v) (let [cb (cid->bytes (get v "/"))]
                (.write out 0xd8) (.write out 42)
                (head out 2 (inc (alength cb))) (.write out 0) (.write out cb 0 (alength cb)))
    (map? v) (let [ks (keys v)]
               (when-not (every? string? ks)
                 (throw (ex-info "DAG-CBOR map keys must be strings" {:keys ks})))
               (head out 5 (count v))
               (doseq [k (sort key-order ks)] (enc out k) (enc out (get v k))))
    (sequential? v) (do (head out 4 (count v)) (doseq [x v] (enc out x)))
    :else (throw (ex-info "value outside the IPLD data model subset" {:value v}))))

(defn encode ^bytes [v] (let [o (ByteArrayOutputStream.)] (enc o v) (.toByteArray o)))

(defn decode
  "Strict decode of the subset `encode` writes. Canonical form is enforced by
   the caller re-encoding and comparing bytes."
  [^bytes bs]
  (let [pos (volatile! 0)
        u8 (fn [] (let [b (bit-and (aget bs @pos) 0xff)] (vswap! pos inc) b))
        arg (fn [ai] (cond (< ai 24) ai
                           (= ai 24) (u8)
                           (= ai 25) (reduce #(+ (* %1 256) %2) 0 (repeatedly 2 u8))
                           (= ai 26) (reduce #(+ (* %1 256) %2) 0 (repeatedly 4 u8))
                           (= ai 27) (reduce #(+ (* %1 256) %2) 0 (repeatedly 8 u8))
                           :else (throw (ex-info "indefinite or reserved length" {:reason :block/not-dag-cbor}))))
        take-bytes (fn [n] (let [r (java.util.Arrays/copyOfRange bs (int @pos) (int (+ @pos n)))]
                             (vswap! pos + n) r))
        item (fn item []
               (let [ib (u8) major (bit-shift-right ib 5) ai (bit-and ib 31)]
                 (case (int major)
                   0 (arg ai)
                   1 (- -1 (arg ai))
                   2 (take-bytes (arg ai))
                   3 (String. ^bytes (take-bytes (arg ai)) "UTF-8")
                   4 (vec (repeatedly (arg ai) item))
                   5 (let [n (arg ai)] (into {} (repeatedly n (fn [] [(item) (item)]))))
                   6 (let [tag (arg ai) payload (item)]
                       (when-not (and (= tag 42) (bytes? payload) (zero? (aget ^bytes payload 0)))
                         (throw (ex-info "only tag 42 links" {:reason :block/not-dag-cbor})))
                       {"/" (str "b" (base32 (java.util.Arrays/copyOfRange ^bytes payload 1 (alength ^bytes payload))))})
                   7 (case (int ai) 20 false 21 true 22 nil
                       (throw (ex-info "unsupported simple value" {:reason :block/not-dag-cbor}))))))
        v (item)]
    (when-not (= @pos (alength bs))
      (throw (ex-info "trailing bytes" {:reason :block/not-dag-cbor})))
    v))

;; ------------------------------------------------------------ block store
(defn resolve-refs [v names]
  (cond
    (and (map? v) (= 1 (count v)) (vector? (get v "/")))
    {"/" (or (names (second (get v "/"))) (throw (ex-info "unknown block ref" {:ref v})))}
    (map? v) (into {} (map (fn [[k x]]
                             [(if (vector? k) (or (names (second k)) (throw (ex-info "unknown key ref" {:ref k}))) k)
                              (resolve-refs x names)]))
                   v)
    (sequential? v) (mapv #(resolve-refs % names) v)
    :else v))

(defn build-store [source]
  (reduce (fn [{:keys [names blocks]} {:keys [name role value]}]
            (let [bs (encode (resolve-refs value names))
                  cid (cid-of bs)]
              {:names (assoc names name cid)
               :blocks (conj blocks {:name name :role role :cid cid
                                     :size (alength bs) :hex (hex bs)})}))
          {:names {} :blocks []}
          (:blocks source)))

(defn load-store [] (read-edn (path "blocks.edn")))

(defn get-block
  "Fetch by CID, check bytes against the CID, decode, and check the bytes are
   canonical (re-encoding the decoded value reproduces them)."
  [store cid]
  (let [entry (some #(when (= cid (:cid %)) %) (:blocks store))]
    (if-not entry
      {:error :block/missing :cid cid}
      (let [bs (unhex (:hex entry))]
        (cond
          (not= cid (cid-of bs)) {:error :block/cid-mismatch :cid cid :actual (cid-of bs)}
          :else (let [v (try (decode bs) (catch Exception e {::err (or (:reason (ex-data e)) :block/not-dag-cbor)}))]
                  (cond
                    (::err v) {:error (::err v) :cid cid}
                    (not= (hex (encode v)) (:hex entry)) {:error :block/not-canonical :cid cid}
                    :else {:value v :cid cid :size (alength bs)})))))))

;; ------------------------------------------------------------ AC3 verifier
(defn fact->triple [{:keys [s p o]}] [s p o])
(defn block-fact->triple [{:strs [s p o]}] [s p o])

(defn var? [t] (and (string? t) (str/starts-with? t "?")))

(defn unify [pattern triple binding]
  (reduce (fn [b [pt v]]
            (cond (nil? b) nil
                  (var? pt) (if (contains? b pt) (when (= (b pt) v) b) (assoc b pt v))
                  :else (when (= pt v) b)))
          binding (map vector pattern triple)))

(defn apply-rule
  "Apply one rule to an ordered list of premise triples. Returns the conclusion
   triple or nil when the premises do not match the rule's patterns."
  [{:strs [premise conclusion]} triples]
  (when (= (count premise) (count triples))
    (when-let [b (reduce (fn [b [pat t]] (when b (unify pat t b))) {} (map vector premise triples))]
      (mapv #(if (var? %) (b %) %) conclusion))))

(defn saturate
  "All facts derivable from `facts` under `rules` (finite: rules introduce no
   new terms)."
  [facts rules]
  (loop [known (set facts)]
    (let [new (set (for [r rules
                         ts (apply (fn cart [& colls]
                                     (if (empty? colls) [[]]
                                         (for [x (first colls) more (apply cart (rest colls))] (cons x more))))
                                   (repeat (count (get r "premise")) known))
                         :let [c (apply-rule r (vec ts))]
                         :when c]
                     c))
          known' (into known new)]
      (if (= known' known) known (recur known')))))

(defn verify-derivation
  "Verifier contract from lang/form-ontology.edn :derivation :reverification.
   `expect` is the verifier side (caller-pinned); `proof` is the prover side.
   Checks run in a fixed order and stop at the first failure, so every
   rejection has exactly one reason."
  [expect proof store]
  (let [{:keys [data-root-cid rule-set-cid proof-format-version premise step conclusion]} proof]
    (cond
      (not (some #{proof-format-version} (:accepted-proof-format-versions expect)))
      {:verdict :reject :reason :derivation/unknown-proof-format}

      (not= data-root-cid (:data-root-cid expect))
      {:verdict :reject :reason :derivation/data-root-mismatch}

      (not= rule-set-cid (:rule-set-cid expect))
      {:verdict :reject :reason :derivation/rule-set-mismatch}

      :else
      (let [root (get-block store (:data-root-cid expect))
            rules (get-block store (:rule-set-cid expect))]
        (cond
          (:error root) {:verdict :reject :reason (:error root) :at :data-root}
          (:error rules) {:verdict :reject :reason (:error rules) :at :rule-set}
          :else
          (let [facts (set (map block-fact->triple (get-in root [:value "facts"])))
                rule-by-id (into {} (map (juxt #(get % "id") identity) (get-in rules [:value "rules"])))
                premises (mapv fact->triple premise)
                result
                (reduce
                 (fn [{:keys [known concls] :as acc} [i {:keys [rule-ref step-premise step-conclusion]}]]
                   (let [dangling (remove #(or (integer? %) (and (vector? %) (= :step (first %)) (< (second %) i)))
                                          step-premise)
                         ps (mapv #(if (integer? %) (premises %) (get concls (second %))) step-premise)
                         concl (fact->triple (if (= :conclusion step-conclusion) conclusion step-conclusion))
                         rule (rule-by-id rule-ref)]
                     (cond
                       (seq dangling)
                       (reduced {:verdict :reject :reason :derivation/step-premise-not-established :step i
                                 :refs (vec dangling)})
                       (not-every? known ps)
                       (reduced {:verdict :reject :reason :derivation/premise-mismatch :step i
                                 :missing (vec (remove known ps))})
                       (nil? rule)
                       (reduced {:verdict :reject :reason :derivation/rule-not-in-rule-set :step i :rule-ref rule-ref})
                       (not= concl (apply-rule rule ps))
                       (reduced {:verdict :reject :reason :derivation/step-conclusion-mismatch :step i})
                       :else (-> acc (update :known conj concl) (update :concls conj concl)))))
                 {:known facts :concls []}
                 (map-indexed vector step))]
            (cond
              (:verdict result) result
              (not= (fact->triple conclusion) (peek (:concls result)))
              {:verdict :reject :reason :derivation/conclusion-not-reached-by-steps
               :steps (count step)}
              (not-every? (:known result) premises)
              {:verdict :reject :reason :derivation/premise-mismatch
               :missing (vec (remove (:known result) premises))}
              (not (contains? (saturate facts (vals rule-by-id)) (fact->triple conclusion)))
              {:verdict :reject :reason :derivation/conclusion-not-derivable}
              :else
              {:verdict :accept
               :conclusion (fact->triple conclusion)
               :fetched {:data-root {:cid (:cid root) :bytes (:size root)}
                         :rule-set {:cid (:cid rules) :bytes (:size rules)}}
               :recomputed-derived (vec (sort (remove facts (saturate facts (vals rule-by-id)))))})))))))

;; ------------------------------------------------------------ AC1 query
(defn link-cid [l] (get l "/"))

(defn pv-row [pv reviews]
  {:definition-cid (link-cid (get pv "definitionCid"))
   :display-name (get pv "displayName")
   :depends-on-definition-cids (vec (sort (map link-cid (get pv "dependsOnDefinitionCid"))))
   :reviews (vec (sort-by :evidence-cid
                          (for [r reviews]
                            {:evidence-cid (link-cid (get r "evidenceCid"))
                             :evidence-path (get r "evidencePath")
                             :review-scope (link-cid (get r "reviewScope"))
                             :reviewer (get r "reviewer")})))})

(defn entries
  "Decoded root as entry sequences. `order` is {:pv perm :review perm}: one
   permutation per collection, applied independently, to model an
   implementation that sees the same data in a different order."
  [root order]
  {:pvs (mapv (vec (get root "programVersions")) (:pv order))
   :reviews (mapv (vec (vals (get root "reviews"))) (:review order))})

(def query-impls
  {:reference
   (fn [root order {:keys [definition-cid]}]
     (let [{:keys [pvs reviews]} (entries root order)]
       (vec (for [[k pv] pvs
                  :when (and (= k definition-cid) (= definition-cid (link-cid (get pv "definitionCid"))))]
              (pv-row pv (filter #(= definition-cid (link-cid (get % "reviewScope"))) reviews))))))

   :select-by-display-name
   (fn [root order {:keys [display-name]}]
     (let [{:keys [pvs reviews]} (entries root order)]
       (vec (for [[_ pv] pvs :when (= display-name (get pv "displayName"))
                  :let [d (link-cid (get pv "definitionCid"))]]
              (pv-row pv (filter #(= d (link-cid (get % "reviewScope"))) reviews))))))

   :reviews-joined-by-display-name
   (fn [root order {:keys [definition-cid]}]
     (let [{:keys [pvs reviews]} (entries root order)
           name-of (into {} (map (fn [[k pv]] [k (get pv "displayName")]) pvs))]
       (vec (for [[k pv] pvs :when (= k definition-cid)]
              (pv-row pv (filter #(= (name-of definition-cid) (name-of (link-cid (get % "reviewScope")))) reviews))))))

   :dependencies-joined-by-display-name
   (fn [root order {:keys [definition-cid]}]
     (let [{:keys [pvs reviews]} (entries root order)
           nm (get-in (into {} pvs) [definition-cid "displayName"])
           deps (mapcat #(get (second %) "dependsOnDefinitionCid") (filter #(= nm (get (second %) "displayName")) pvs))]
       (vec (for [[k pv] pvs :when (= k definition-cid)]
              (pv-row (assoc pv "dependsOnDefinitionCid" (distinct deps))
                      (filter #(= definition-cid (link-cid (get % "reviewScope"))) reviews))))))

   :zip-reviews-by-position
   ;; Pairs the i-th version with the i-th review. Correct only while both
   ;; collections happen to be in matching order.
   (fn [root order {:keys [definition-cid]}]
     (let [{:keys [pvs reviews]} (entries root order)]
       (vec (for [[i [k pv]] (map-indexed vector pvs) :when (= k definition-cid)]
              (pv-row pv [(nth reviews i)])))))

   :first-match-by-display-name
   (fn [root order {:keys [definition-cid]}]
     (let [{:keys [pvs reviews]} (entries root order)
           nm (get-in (into {} pvs) [definition-cid "displayName"])
           [_ pv] (first (filter #(= nm (get (second %) "displayName")) pvs))
           d (link-cid (get pv "definitionCid"))]
       [(pv-row pv (filter #(= d (link-cid (get % "reviewScope"))) reviews))]))})

(defn resolve-path [v p]
  (reduce (fn [x seg] (cond (and (string? seg) (map? x)) (get x seg)
                            (and (integer? seg) (vector? x)) (get x seg)
                            :else nil))
          v p))

(defn check-query-result
  "Judge one query result against the fixture expectation. Distinct reasons
   for each way a result can go wrong."
  [store expected rows]
  (let [row (first rows)
        exp-cids (set (map :evidence-cid (:reviews expected)))]
    (cond
      (not= 1 (count rows)) {:ok false :reason :query/ambiguous-selection :rows (count rows)}
      (not= (:definition-cid expected) (:definition-cid row)) {:ok false :reason :query/wrong-version}
      (not= (:depends-on-definition-cids expected) (:depends-on-definition-cids row))
      {:ok false :reason :query/foreign-dependency}
      (or (some #(not= (:definition-cid expected) (:review-scope %)) (:reviews row))
          (not= exp-cids (set (map :evidence-cid (:reviews row)))))
      {:ok false :reason :query/foreign-review-evidence}
      (not= (:reviews expected) (:reviews row)) {:ok false :reason :query/review-mismatch}
      :else
      (let [ev (for [r (:reviews row)]
                 (let [b (get-block store (:evidence-cid r))
                       st (when-not (:error b) (resolve-path (:value b) (:evidence-path r)))]
                   (cond (:error b) (:error b)
                         (nil? st) :query/evidence-path-unresolved
                         (not= (:review-scope r) (link-cid (get st "scope"))) :query/evidence-scope-mismatch
                         (not= (:reviewer r) (get st "reviewer")) :query/evidence-reviewer-mismatch
                         :else :ok)))]
        (if (every? #{:ok} ev) {:ok true} {:ok false :reason (first (remove #{:ok} ev))})))))

(defn permutations [xs]
  (if (<= (count xs) 1) [xs]
      (for [i (range (count xs)) p (permutations (vec (concat (subvec xs 0 i) (subvec xs (inc i)))))]
        (vec (cons (xs i) p)))))

(defn orders
  "Every permutation of programVersion entries crossed with every permutation
   of review entries (2 x 2 here). Each collection gets its own permutation;
   nothing is chosen by collection size."
  [root]
  (let [npv (count (get root "programVersions")) nr (count (get root "reviews"))]
    (vec (for [pp (permutations (vec (range npv))) rp (permutations (vec (range nr)))]
           {:pv pp :review rp}))))

(defn observed-order
  "The entry order an implementation actually receives under `order`: DefCID
   keys and evidence CIDs, in sequence."
  [root order]
  (let [{:keys [pvs reviews]} (entries root order)]
    [(mapv first pvs) (mapv #(link-cid (get % "evidenceCid")) reviews)]))

;; ------------------------------------------------------------ AC2 projection
(defn project [root]
  (let [k "https://kotoba-lang.org/ns/kotoba#"]
    (into (sorted-set)
          (concat
           (for [[d pv] (get root "programVersions")
                 t (concat [[d (str k "displayName") (get pv "displayName")]
                            [d (str k "sourceKind") (get pv "sourceKind")]]
                           (for [dep (get pv "dependsOnDefinitionCid")] [d (str k "dependsOnDefinitionCid") (link-cid dep)])
                           (when-let [v (get pv "validTo")] [[d (str k "validTo") v]]))]
             t)
           (for [[e r] (get root "reviews")
                 t [[e (str k "reviewScope") (link-cid (get r "reviewScope"))]
                    [e (str k "evidencePath") (pr-str (get r "evidencePath"))]
                    [e (str k "reviewedBy") (get r "reviewer")]]]
             t)))))

;; ------------------------------------------------------------ runner
(def failures (atom []))
(defn report! [ok? label & [detail]]
  (println (if ok? "PASS" "FAIL") label (if detail (pr-str detail) ""))
  (when-not ok? (swap! failures conj label)))

(defn load-case [f] (read-edn (path f)))

(defn apply-mutation [base {mpath :path from :from to :to}]
  {:pre [(= from (get-in base mpath))]}
  (assoc-in base mpath to))

(defn leaf-diffs [a b p]
  (cond
    (and (map? a) (map? b)) (mapcat #(leaf-diffs (get a %) (get b %) (conj p %)) (distinct (concat (keys a) (keys b))))
    (and (sequential? a) (sequential? b) (= (count a) (count b))) (mapcat #(leaf-diffs (nth a %) (nth b %) (conj p %)) (range (count a)))
    (= a b) []
    :else [p]))

(defn check-store []
  (let [source (read-edn (path "blocks-source.edn"))
        built (build-store source)
        stored (load-store)]
    (report! (= (:blocks built) (:blocks stored)) "store: blocks.edn regenerates byte-identically from blocks-source.edn")
    (doseq [{:keys [name cid]} (:blocks stored)]
      (let [r (get-block stored cid)]
        (report! (not (:error r)) (str "store: fetch " name " " cid " -> sha2-256 matches CID, decodes, canonical") (select-keys r [:error :size]))))
    ;; integrity controls on the store itself
    (let [{:keys [cid hex]} (first (:blocks stored))
          flipped (str (subs hex 0 (- (count hex) 2)) (if (str/ends-with? hex "00") "01" "00"))
          tampered (assoc-in stored [:blocks 0 :hex] flipped)]
      (report! (= :block/cid-mismatch (:error (get-block tampered cid))) "store control: one flipped byte -> :block/cid-mismatch")
      (report! (= :block/missing (:error (get-block stored "bafyreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"))) "store control: absent CID -> :block/missing"))
    stored))

(defn check-ac3 [manifest store]
  (let [expect (get-in manifest [:verifier-expectations :ac3])
        names (into {} (map (juxt :name :cid) (:blocks store)))
        cases (filter #(= :ac3-derivation-reverification (:acceptance %)) (:cases manifest))
        by-id (into {} (map (juxt :id #(load-case (:file %))) cases))]
    (report! (and (= (:data-root-cid expect) (names :ac3/data-root))
                  (= (:rule-set-cid expect) (names :ac3/rule-set)))
             "ac3: manifest verifier expectation = CIDs of the stored :ac3/data-root and :ac3/rule-set blocks"
             expect)
    (doseq [{:keys [file kind expected-reason id] :as entry} cases]
      (let [c (load-case file)
            _ (report! (= :ac3 (:verifier-expectation c) (:verifier-expectation entry))
                       (str "ac3 " id ": bound to the shared manifest expectation :ac3"))
            _ (report! (not-any? #(contains? c %) [:data-root-cid :rule-set-cid :expected-data-root-cid])
                       (str "ac3 " id ": case carries no verifier-side CID of its own"))
            pos (by-id (:base c))
            _ (when (= kind :reject)
                (report! (= :accept (get-in pos [:expect :verdict]))
                         (str "ac3 " id ": base " (:base c) " is a positive case")))
            proof (if (= kind :accept) (:proof c) (:proof (apply-mutation pos (:mutation c))))
            r (verify-derivation expect proof store)]
        (if (= kind :accept)
          (do (report! (= :accept (:verdict r)) (str "ac3 " id ": accept") (dissoc r :recomputed-derived))
              (report! (= (fact->triple (get-in c [:expect :conclusion])) (:conclusion r))
                       (str "ac3 " id ": recomputed conclusion equals expected"))
              (report! (= (mapv fact->triple (get-in c [:expect :recomputed-derived])) (:recomputed-derived r))
                       (str "ac3 " id ": independent saturation of fetched facts+rules") (:recomputed-derived r)))
          (let [diffs (leaf-diffs (:proof pos) proof [:proof])
                mp (get-in c [:mutation :path])]
            (report! (and (seq diffs) (every? #(= mp (vec (take (count mp) %))) diffs))
                     (str "ac3 " id ": proof differs from the positive proof in exactly one field") (vec diffs))
            (report! (and (= :reject (:verdict r)) (= expected-reason (:reason r) (get-in c [:expect :reason])))
                     (str "ac3 " id ": reject " expected-reason) r)))))
    (let [reasons (map :expected-reason (filter #(= :reject (:kind %)) cases))]
      (report! (= (count reasons) (count (set reasons))) "ac3: every negative has a distinct rejection reason" (vec reasons)))))

(defn check-definition-identity [verified-defcid form-cid candidate]
  (cond
    (and form-cid (= form-cid (:definition-cid candidate)))
    {:verdict :reject :reason :identity/form-cid-as-defcid}
    (and verified-defcid (= verified-defcid (:definition-cid candidate)))
    {:verdict :accept}
    :else
    {:verdict :reject :reason :identity/unverified-definition-cid}))

(defn check-identity-boundary [manifest vectors]
  (let [entries (filter #(= :boundary-check (:acceptance %)) (:cases manifest))
        {:keys [id kind type file expected-reason]} (first entries)
        fixture (when file
                  (with-open [reader (java.io.PushbackReader. (io/reader (path file)))]
                    (let [value (edn/read {:eof ::eof} reader)]
                      (when-not (= ::eof (edn/read {:eof ::eof} reader))
                        (throw (ex-info "Trailing EDN in identity-boundary fixture" {:file file})))
                      value)))
        {:keys [source-form candidate expect]} fixture
        form-cid (when (integer? source-form) (cid-of (encode source-form)))
        {:keys [definition-cid canonical-hex]} (some #(when (= :pure-const (:id %)) %) (:vectors vectors))
        verified-defcid (when (and (= 2 (:payload-version vectors))
                                   canonical-hex
                                   (= definition-cid (cid-of (unhex canonical-hex))))
                          definition-cid)]
    (report! (and (= 1 (count entries))
                  (= :negative-form-cid-as-defcid id (:kotoba.lang.form-ontology.case/id fixture))
                  (= :reject kind (:kotoba.lang.form-ontology.case/kind fixture) (:verdict expect))
                  (= :identity-boundary type)
                  (= :boundary-check (:kotoba.lang.form-ontology.case/acceptance fixture))
                  (= :identity/form-cid-as-defcid expected-reason (:expected-reason fixture) (:reason expect))
                  form-cid
                  (= form-cid (:data-root-cid fixture) (:source-block-cid candidate) (:definition-cid candidate))
                  (= :pure-form (:source-kind candidate)))
             "identity boundary: manifest fixture binds the candidate to the computed Form block CID")
    (let [result (check-definition-identity verified-defcid form-cid candidate)]
      (report! (= {:verdict :reject :reason :identity/form-cid-as-defcid} result)
               "identity boundary: Form block CID rejected as a definition CID" result))
    (let [result (check-definition-identity verified-defcid form-cid
                                            (assoc candidate :definition-cid definition-cid))]
      (report! (and verified-defcid (= {:verdict :accept} result))
               "identity boundary: verified payload-v2 DefCID accepted with the same source CID" result))))

(defn check-ac1 [manifest store vectors]
  (let [entry (first (filter #(= :ac1-program-version-review-query (:acceptance %)) (:cases manifest)))
        c (load-case (:file entry))
        names (into {} (map (juxt :name :cid) (:blocks store)))
        rootb (get-block store (:data-root-cid c))
        root (:value rootb)
        sealed (into {} (map (fn [v] [(:definition-cid v) (vec (sort (:definition/dependencies (:definition v))))]) (:vectors vectors)))]
    (report! (and (not (:error rootb)) (= (:data-root-cid c) (names :ac1/data-root)))
             "ac1: data-root-cid is the stored :ac1/data-root block, fetched and checked" (select-keys rootb [:error :size]))
    (report! (= #{"acme/main"} (set (map #(get % "displayName") (vals (get root "programVersions")))))
             "ac1: both versions in the root carry the same display name")
    (let [os (orders root)
          observed (mapv #(observed-order root %) os)
          ident (observed-order root {:pv (vec (range 2)) :review (vec (range 2))})
          rev-pv [(vec (reverse (first ident))) (second ident)]
          rev-review [(first ident) (vec (reverse (second ident)))]]
      (report! (= (count os) (count (set observed)) 4)
               "ac1: the 4 order runs feed 4 distinct (version order, review order) inputs" observed)
      (report! (and (some #{rev-pv} observed) (some #{rev-review} observed))
               "ac1: the runs include versions-only reversed and reviews-only reversed"))
    (doseq [q (:queries c)]
      (let [d (get-in q [:where :definition-cid])]
        (report! (= (sealed d) (get-in q [:expect :depends-on-definition-cids]))
                 (str "ac1 " d ": expected deps = sealed payload-v2 deps in code-identity-vectors.edn") (sealed d))
        (let [results (for [o (orders root)] ((query-impls :reference) root o (:where q)))]
          (report! (apply = results) (str "ac1 " d ": reference result identical across " (count results) " input orders"))
          (report! (:ok (check-query-result store (:expect q) (first results)))
                   (str "ac1 " d ": deps and only this version's review evidence returned; evidence path resolves in the evidence block")
                   (check-query-result store (:expect q) (first results))))))
    ;; root bytes do not depend on input entry order
    (let [src (read-edn (path "blocks-source.edn"))
          rev-src (update src :blocks (fn [bs] (mapv #(if (= :ac1/data-root (:name %))
                                                        (-> %
                                                            (update-in [:value "programVersions"] (fn [m] (into {} (reverse (vec m)))))
                                                            (update-in [:value "reviews"] (fn [m] (into {} (reverse (vec m))))))
                                                        %) bs)))]
      (report! (= (names :ac1/data-root) (get-in (build-store rev-src) [:names :ac1/data-root]))
               "ac1: root CID is the same when the source lists versions and reviews in reverse order"))
    (let [dn (:display-name-control c)
          rows ((query-impls :select-by-display-name) root (first (orders root)) (:where dn))]
      (report! (= (:expect-count dn) (count rows))
               (str "ac1 control: selecting by display name alone returns " (count rows) " versions")))
    (doseq [{:keys [impl query reason]} (:negative-controls c)]
      (let [q (first (filter #(= query (get-in % [:where :definition-cid])) (:queries c)))
            where (if (= impl :select-by-display-name) (get-in c [:display-name-control :where]) (:where q))
            results (for [o (orders root)] ((query-impls impl) root o where))
            ;; Judge every input order. Same failure under all orders -> that
            ;; reason; verdicts that differ by order, or passing results that
            ;; differ by order -> :query/order-dependent.
            verdicts (map #(check-query-result store (:expect q) %) results)
            verdict (cond
                      (not (apply = verdicts)) {:ok false :reason :query/order-dependent}
                      (and (:ok (first verdicts)) (not (apply = results))) {:ok false :reason :query/order-dependent}
                      :else (first verdicts))]
        (report! (and (not (:ok verdict)) (= reason (:reason verdict)))
                 (str "ac1 negative control " impl " on " query " -> " reason) verdict)))
    (let [rs (map :reason (remove #(= :query/order-dependent (:reason %)) (:negative-controls c)))]
      (report! (= (count rs) (count (set rs)) 3)
               "ac1: display-name selection, foreign evidence and foreign dependency controls fail for distinct reasons" (vec rs)))
    (report! (= #{:first-match-by-display-name :zip-reviews-by-position}
                (set (map :impl (filter #(= :query/order-dependent (:reason %)) (:negative-controls c)))))
             "ac1: one version-order-dependent and one review-order-dependent control")))

(def kotoba-valid-to "https://kotoba-lang.org/ns/kotoba#validTo")

(defn verify-update
  "AC2 update contract (lang/form-ontology.edn :projection :update-check).
   Fetch and check both roots, rebuild both fact sets, and accept only if the
   new root links the old one, the old fact set has no expected revocation,
   the new fact set has it, no other version gains a validTo, and the update
   changes nothing but that one row. First failure wins."
  [store old-cid new-cid revocation]
  (let [old (get-block store old-cid) new (get-block store new-cid)]
    (cond
      (:error old) {:verdict :reject :reason (:error old) :at :old-root}
      (:error new) {:verdict :reject :reason (:error new) :at :new-root}
      (not= old-cid (link-cid (get (:value new) "previousRoot")))
      {:verdict :reject :reason :update/previous-root-mismatch}
      :else
      (let [f-old (project (:value old)) f-new (project (:value new))
            valid-to (fn [fs] (set (filter #(= kotoba-valid-to (second %)) fs)))]
        (cond
          (contains? f-old revocation) {:verdict :reject :reason :update/revocation-in-old-root}
          (some #(not= (first revocation) (first %)) (valid-to f-new))
          {:verdict :reject :reason :update/revocation-on-other-version
           :rows (vec (remove #(= (first revocation) (first %)) (valid-to f-new)))}
          (not (contains? f-new revocation)) {:verdict :reject :reason :update/revocation-missing}
          (not= #{revocation} (set (remove f-old f-new)))
          {:verdict :reject :reason :update/unexpected-change :added (vec (remove f-old f-new))}
          (seq (remove f-new f-old))
          {:verdict :reject :reason :update/unexpected-change :removed (vec (remove f-new f-old))}
          :else {:verdict :accept :old-facts (count f-old) :new-facts (count f-new)
                 :added [revocation]})))))

(defn check-ac2 [manifest store]
  (let [cases (filter #(= :ac2-deterministic-rebuild (:acceptance %)) (:cases manifest))
        pos (load-case (:file (first (filter #(= :accept (:kind %)) cases))))
        old-cid (:data-root-cid pos)
        names (into {} (map (juxt :name :cid) (:blocks store)))
        revocation (get-in pos [:expect :revocation])
        old (get-block store old-cid)]
    (report! (= old-cid (names :ac1/data-root)) "ac2: old root is the stored :ac1/data-root block")
    (report! (= (project (:value old)) (project (:value (get-block store old-cid))))
             "ac2: rebuilding from the same root gives the same fact set" (count (project (:value old))))
    (report! (= revocation ["bafyreiarrzdga4uwvk6miw6rdndih4z56xgtd4qz25tb3gxld7toolyaiu" kotoba-valid-to "2026-11-30"])
             "ac2: expected revocation row is fixed to [DefCID B, validTo, 2026-11-30]")
    (doseq [{:keys [file kind expected-reason id]} cases]
      (let [c (load-case file)
            new-cid (get-in c [:update :new-root-cid])
            r (verify-update store old-cid new-cid revocation)]
        (report! (= old-cid (:data-root-cid c)) (str "ac2 " id ": same old root as the positive case"))
        (if (= kind :accept)
          (report! (= :accept (:verdict r)) (str "ac2 " id ": accept; rebuilt new facts add exactly the revocation row") r)
          (report! (and (= :reject (:verdict r)) (= expected-reason (:reason r) (get-in c [:expect :reason])))
                   (str "ac2 " id ": reject " expected-reason) r))))
    (let [rs (map :expected-reason (filter #(= :reject (:kind %)) cases))]
      (report! (= (count rs) (count (set rs))) "ac2: negatives fail for distinct reasons" (vec rs)))))

(defn export! [out]
  (let [store (load-store)]
    (.mkdirs (io/file out))
    (doseq [{:keys [cid hex]} (:blocks store)]
      (with-open [o (io/output-stream (io/file out (str cid ".dag-cbor")))] (.write o ^bytes (unhex hex)))
      (spit (io/file out (str cid ".dag-json"))
            (letfn [(j [v] (cond (link? v) (str "{\"/\":" (pr-str (get v "/")) "}")
                                 (map? v) (str "{" (str/join "," (map (fn [k] (str (pr-str k) ":" (j (get v k)))) (sort key-order (keys v)))) "}")
                                 (sequential? v) (str "[" (str/join "," (map j v)) "]")
                                 :else (pr-str v)))]
              (j (:value (get-block store cid))))))
    (println "exported" (count (:blocks store)) "blocks to" out)))

(let [[cmd arg] *command-line-args*]
  (case (or cmd "check")
    "gen" (let [built (build-store (read-edn (path "blocks-source.edn")))]
            (spit (path "blocks.edn")
                  (str ";; GENERATED by `bb scripts/check-form-ontology-conformance.bb gen` from\n"
                       ";; blocks-source.edn. Do not hand-edit. DAG-CBOR, sha2-256, CIDv1 base32.\n"
                       ";; :hex is the exact block bytes; :cid is computed from those bytes.\n"
                       (with-out-str (pp/pprint {:kotoba.lang.form-ontology.blocks/version 1
                                                 :codec :dag-cbor :multihash :sha2-256 :cid-version 1
                                                 :source "blocks-source.edn"
                                                 :blocks (:blocks built)}))))
            (doseq [[n c] (:names built)] (println n c)))
    "export" (export! arg)
    "check" (let [manifest (read-edn (path "manifest.edn"))
                  store (check-store)
                  vectors (read-edn "lang/code-identity-vectors.edn")]
              (check-ac1 manifest store vectors)
              (check-ac2 manifest store)
              (check-ac3 manifest store)
              (check-identity-boundary manifest vectors)
              (println)
              (if (seq @failures)
                (do (println (count @failures) "FAILED") (System/exit 1))
                (println "ALL PASS")))))
