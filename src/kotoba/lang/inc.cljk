(ns kotoba.lang.inc
  "Inc (Theory of Incidence) over finite models, as the relational base of the
  Kotoba ontology (KOTOBA-1013).

  A model is plain data:

    {:inc/carrier  #{i ...}
     :inc/type     {i t}
     :inc/boundary {i [{:inc/i j :inc/role r :inc/sign s :inc/mult n} ...]}
     :inc/resonance #{[i j k] ...}     ; k is a resonant mode of i and j
     :inc/selected {[i j] k}}          ; a computable selection (Inc's glue)

  The judgments are computed, not proved: bisimulation as a greatest fixed
  point on a finite enumerated model, congruence of resonance on a quotient
  (the condition under which resonance descends exactly), and preservation and
  reflection of resonance along a map. `from-incidences` reads a set of
  content-addressed incidences as a model without changing the incidence
  payload. The normative shape is `lang/inc.edn`.

  Nothing here is authority: a model, a bisimulation or a quotient is data."
  (:require [kotoba.lang.incidence :as incidence]))

(def version 1)

(def model-fields
  #{:inc/carrier :inc/type :inc/boundary :inc/resonance :inc/selected})

(def endpoint-fields #{:inc/i :inc/role :inc/sign :inc/mult})

(def signs #{-1 0 1})

(def default-sign 0)
(def default-mult 1)
(def sign-facts-key :inc/signs)
(def mult-facts-key :inc/mults)

;; ── model ────────────────────────────────────────────────────────────────────

(defn endpoint
  ([i role] (endpoint i role default-sign default-mult))
  ([i role sign mult]
   {:inc/i i :inc/role role :inc/sign sign :inc/mult mult}))

(defn model
  "Construct the closed model shape. Missing parts default to empty."
  [{:keys [carrier type boundary resonance selected]
    :or {carrier #{} type {} boundary {} resonance #{} selected {}}}]
  {:inc/carrier (set carrier)
   :inc/type type
   :inc/boundary boundary
   :inc/resonance (set resonance)
   :inc/selected selected})

(defn boundary-of [m i] (get (:inc/boundary m) i []))

(defn type-of [m i] (get (:inc/type m) i))

(defn- endpoint-key [e]
  (pr-str [(:inc/role e) (:inc/sign e) (:inc/mult e) (:inc/i e)]))

(defn canonical-boundary
  "A boundary as an order-insensitive sequence: incidence roles are sets, so
  endpoint order carries no meaning here."
  [endpoints]
  (vec (sort-by endpoint-key endpoints)))

(defn- endpoint-error [m e]
  (cond
    (not (and (map? e) (= endpoint-fields (set (keys e)))))
    {:problem :inc/endpoint-fields :endpoint e}
    (not (contains? (:inc/carrier m) (:inc/i e)))
    {:problem :inc/endpoint-outside-carrier :endpoint e}
    (not (keyword? (:inc/role e)))
    {:problem :inc/endpoint-role :endpoint e}
    (not (contains? signs (:inc/sign e)))
    {:problem :inc/endpoint-sign :endpoint e}
    (not (and (integer? (:inc/mult e)) (pos? (:inc/mult e))))
    {:problem :inc/endpoint-mult :endpoint e}))

(defn model-error
  "A fail-closed diagnostic for the model shape and Inc's consistency
  conditions that a finite model can check, or nil."
  [m]
  (let [carrier (:inc/carrier m)]
    (or
     (when-not (and (map? m) (= model-fields (set (keys m))))
       {:problem :inc/model-fields})
     (when-not (set? carrier) {:problem :inc/carrier})
     (some (fn [i]
             (when-not (contains? (:inc/type m) i)
               {:problem :inc/untyped-object :object i}))
           carrier)
     (some (fn [[i endpoints]]
             (or (when-not (contains? carrier i)
                   {:problem :inc/boundary-outside-carrier :object i})
                 (when-not (sequential? endpoints)
                   {:problem :inc/boundary-not-sequential :object i})
                 (some #(endpoint-error m %) endpoints)
                 (when (some #(= i (:inc/i %)) endpoints)
                   {:problem :inc/direct-self-reference :object i})))
           (:inc/boundary m))
     (some (fn [t]
             (when-not (and (vector? t) (= 3 (count t))
                            (every? #(contains? carrier %) t))
               {:problem :inc/resonance-triple :triple t}))
           (:inc/resonance m))
     (some (fn [[pair k]]
             (when-not (contains? (:inc/resonance m) (conj (vec pair) k))
               {:problem :inc/selected-mode-not-resonant :pair pair :mode k}))
           (:inc/selected m)))))

;; ── incidences as a model ────────────────────────────────────────────────────

(defn incidence-endpoints
  "One endpoint per role participant. Sign and multiplicity come from the
  optional facts maps `:inc/signs` / `:inc/mults` (role -> value) and default
  to 0 and 1; the incidence payload is not extended."
  [block]
  (let [facts (:incidence/facts block)
        signs-by-role (get facts sign-facts-key {})
        mults-by-role (get facts mult-facts-key {})]
    (canonical-boundary
     (for [[role refs] (:incidence/roles block)
           ref refs]
       (endpoint ref role
                 (get signs-by-role role default-sign)
                 (get mults-by-role role default-mult))))))

(defn from-incidences
  "Read incidence blocks as a model. Each block is an object named by its CID
  and typed by its kind; each participant is an object typed by its reference
  kind with an empty boundary. Parents are lineage, not boundary, and are left
  to the dynamic layer. RESONANCE is supplied by the caller as triples over the
  same objects: an incidence says what happened, resonance says what modes are
  admissible."
  ([blocks] (from-incidences blocks #{} {}))
  ([blocks resonance selected]
   (let [cids (map incidence/incidence-cid blocks)
         participants (set (for [b blocks
                                 refs (vals (:incidence/roles b))
                                 ref refs]
                             ref))]
     (model
      {:carrier (into (set cids) participants)
       :type (merge (into {} (map (fn [ref] [ref (:ref/type ref)]) participants))
                    (zipmap cids (map :incidence/kind blocks)))
       :boundary (zipmap cids (map incidence-endpoints blocks))
       :resonance resonance
       :selected selected}))))

;; ── observation: approxEq and bisimulation ───────────────────────────────────

(defn approx-eq?
  "Inc's approxEq: same type and the same boundary."
  [m i j]
  (and (= (type-of m i) (type-of m j))
       (= (canonical-boundary (boundary-of m i))
          (canonical-boundary (boundary-of m j)))))

(defn- label [e] [(:inc/role e) (:inc/sign e) (:inc/mult e)])

(defn- matched-one-way? [rel from to]
  (every? (fn [e]
            (some (fn [e']
                    (and (= (label e) (label e'))
                         (contains? rel [(:inc/i e) (:inc/i e')])))
                  to))
          from))

(defn boundary-matched?
  "Every endpoint on either side has an endpoint on the other with the same
  role, sign and multiplicity whose references are related by REL. Matching in
  both directions, not a bijection of the endpoint lists (as in Inc)."
  [m rel i j]
  (let [bi (boundary-of m i) bj (boundary-of m j)]
    (and (matched-one-way? rel bi bj)
         (matched-one-way? rel bj bi))))

(defn bisimulation
  "The greatest bisimulation on a finite model, as a set of ordered pairs:
  start from all pairs of the same type and remove pairs whose boundaries do
  not match until nothing changes."
  [m]
  (let [carrier (vec (:inc/carrier m))]
    (loop [rel (set (for [i carrier j carrier
                          :when (= (type-of m i) (type-of m j))]
                      [i j]))]
      (let [next-rel (set (filter (fn [[i j]] (boundary-matched? m rel i j)) rel))]
        (if (= next-rel rel) rel (recur next-rel))))))

(defn bisimilar? [m i j] (contains? (bisimulation m) [i j]))

(defn classes
  "Partition the carrier by an equivalence given as a set of pairs. Returns a
  map object -> class, where a class is the set of its members."
  [m rel]
  (into {}
        (for [i (:inc/carrier m)]
          [i (set (for [j (:inc/carrier m) :when (contains? rel [i j])] j))])))

(defn bisimulation-classes [m] (classes m (bisimulation m)))

;; ── interaction: resonance and selection ─────────────────────────────────────

(defn resonates? [m i j k] (contains? (:inc/resonance m) [i j k]))

(defn modes
  "All resonant modes of the input pair (i, j)."
  [m i j]
  (set (for [[a b k] (:inc/resonance m) :when (and (= a i) (= b j))] k)))

(defn selected-mode [m i j] (get (:inc/selected m) [i j]))

(defn unsound-selections
  "Selections whose mode does not resonate. Empty when selection is sound.
  The absence of a selection says nothing about the absence of modes."
  [m]
  (vec (for [[[i j] k] (:inc/selected m)
             :when (not (resonates? m i j k))]
         {:pair [i j] :mode k})))

(defn functional?
  "Every input pair has at most one resonant mode: the case in which resonance
  is a partial operation and selection has nothing to choose."
  [m]
  (every? #(<= (count %) 1)
          (vals (group-by (fn [[i j _]] [i j]) (:inc/resonance m)))))

(defn non-associative-witnesses
  "Inc's AssociativeResonanceSpec, checked over the carrier:
  (exists u. R i j u and R u k o) iff (exists v. R j k v and R i v o).
  Returns the [i j k o] at which the two parenthesizations disagree."
  [m]
  (let [carrier (:inc/carrier m)]
    (vec (for [i carrier j carrier k carrier o carrier
               :let [left (boolean (some #(resonates? m % k o) (modes m i j)))
                     right (boolean (some #(resonates? m i % o) (modes m j k)))]
               :when (not= left right)]
           {:inputs [i j k] :outcome o :left left :right right}))))

(defn associative? [m] (empty? (non-associative-witnesses m)))

;; ── identification: congruence and exact descent ─────────────────────────────

(defn congruence-witnesses
  "QuotientResonanceCongruent for the equivalence REL (a set of pairs):
  i ~ i', j ~ j', k ~ k' implies (R i j k iff R i' j' k'). Returns, per class
  triple whose members disagree, one resonant and one non-resonant
  representative triple."
  [m rel]
  (let [cls (classes m rel)
        reps (distinct (vals cls))]
    (vec (for [ci reps cj reps ck reps
               :let [triples (for [i ci j cj k ck] [i j k])
                     yes (some #(when (contains? (:inc/resonance m) %) %) triples)
                     no (some #(when-not (contains? (:inc/resonance m) %) %) triples)]
               :when (and yes no)]
           {:classes [ci cj ck] :resonant yes :not-resonant no}))))

(defn congruent? [m rel] (empty? (congruence-witnesses m rel)))

(defn descend
  "Resonance on the quotient by REL, if it descends exactly. Exact descent
  exists iff the congruence holds (Inc's resonanceRelationDescendsExactly_iff),
  and is then unique. Otherwise returns the witnesses: the observation is too
  coarse for an exact account of these interactions."
  [m rel]
  (let [witnesses (congruence-witnesses m rel)]
    (if (seq witnesses)
      {:inc/exact false :inc/witnesses witnesses}
      (let [cls (classes m rel)]
        {:inc/exact true
         :inc/classes (set (vals cls))
         :inc/resonance (set (for [[i j k] (:inc/resonance m)]
                               [(cls i) (cls j) (cls k)]))}))))

;; ── translation: preservation and reflection ─────────────────────────────────

(defn translation-report
  "Compare resonance along F (a map from SOURCE objects to TARGET objects).
  Preservation: R i j k => R' f(i) f(j) f(k). Reflection: R' f(i) f(j) f(k) =>
  R i j k, over source triples. :added lists target triples over the image that
  no source triple maps to -- what the translation may add."
  [source target f]
  (let [img (fn [[i j k]] [(f i) (f j) (f k)])
        carrier (:inc/carrier source)
        preservation (vec (for [t (:inc/resonance source)
                                :when (not (contains? (:inc/resonance target) (img t)))]
                            t))
        reflection (vec (for [i carrier j carrier k carrier
                              :let [t [i j k]]
                              :when (and (contains? (:inc/resonance target) (img t))
                                         (not (contains? (:inc/resonance source) t)))]
                          t))
        image (set (map f carrier))
        mapped (set (map img (:inc/resonance source)))
        added (vec (for [t (:inc/resonance target)
                         :when (and (every? #(contains? image %) t)
                                    (not (contains? mapped t)))]
                     t))]
    {:inc/preserves (empty? preservation)
     :inc/reflects (empty? reflection)
     :inc/preservation-failures preservation
     :inc/reflection-failures reflection
     :inc/added added}))
