(ns kotoba.lang.ripo
  "RIPO relations as incidence kinds, and the semantic views derived from the
  Inc base (KOTOBA-1015).

  The base is a set of content-addressed incidences read as an Inc model
  (`kotoba.lang.inc`). Individuals, binary links and a single canonical state
  are views over it: each is computed under a stated observation and policy,
  says whether it is exact, and lists what it lost when it is not. A write
  through a view becomes a `:ripo/proposal` incidence, only when the view is
  exact and names one target. Nothing here admits or enacts anything.

  The normative shape is `lang/ripo.edn`."
  (:require [kotoba.lang.incidence :as incidence]
            [kotoba.lang.inc :as inc]))

(def version 1)

(def kinds
  {:ripo/about       {:roles #{:description :referent} :facts #{}}
   :ripo/valid-at    {:roles #{:description} :facts #{:ripo/t}}
   :ripo/transition  {:roles #{:from :to} :facts #{:ripo/t0 :ripo/t1}}
   :ripo/observes    {:roles #{:observation :claim} :facts #{}}
   :ripo/supports    {:roles #{:evidence :claim} :facts #{}}
   :ripo/continues   {:roles #{:from :to} :facts #{:ripo/t0 :ripo/t1}
                      :policies :non-empty}
   :ripo/proposal    {:roles #{:target} :facts #{:ripo/change}}})

(def canonical-rules #{:unique :writer})

;; ── typed relations ─────────────────────────────────────────────────────────

(defn the
  "The single participant of ROLE in BLOCK."
  [block role]
  (first (get (:incidence/roles block) role)))

(defn relation
  "Construct a RIPO relation incidence. ROLES maps role -> one typed-ref."
  ([kind roles] (relation kind roles {}))
  ([kind roles opts]
   (incidence/incidence kind
                        (into {} (map (fn [[r ref]] [r #{ref}]) roles))
                        opts)))

(defn relation-error
  "A fail-closed diagnostic for a RIPO relation, or nil. Checks the closed
  incidence shape first, then the kind's roles (one participant each), its
  required facts, and that continues names at least one policy."
  [block]
  (or (incidence/incidence-error block)
      (let [kind (:incidence/kind block)
            spec (get kinds kind)
            roles (:incidence/roles block)
            facts (:incidence/facts block)]
        (cond
          (nil? spec) {:problem :ripo/unknown-kind :kind kind}
          (not= (:roles spec) (set (keys roles)))
          {:problem :ripo/roles :kind kind :expected (:roles spec)}
          (not (every? #(= 1 (count %)) (vals roles)))
          {:problem :ripo/role-not-singleton :kind kind}
          (not (every? #(contains? facts %) (:facts spec)))
          {:problem :ripo/facts :kind kind :expected (:facts spec)}
          (and (= :non-empty (:policies spec))
               (empty? (:incidence/policies block)))
          {:problem :ripo/continues-without-policy}
          (and (contains? (:facts spec) :ripo/t0)
               (not (and (integer? (:ripo/t0 facts)) (integer? (:ripo/t1 facts))
                         (< (:ripo/t0 facts) (:ripo/t1 facts)))))
          {:problem :ripo/time-does-not-increase :kind kind}))))

(defn- of-kind [blocks kind] (filter #(= kind (:incidence/kind %)) blocks))

(defn world-errors
  "Conditions over a set of RIPO relations (RIPO §3): a transition's two
  descriptions are about one referent and valid at the transition's times."
  [blocks]
  (let [abouts (of-kind blocks :ripo/about)
        referents (fn [d] (set (for [a abouts :when (= d (the a :description))]
                                 (the a :referent))))
        valid-at? (fn [d t] (some #(and (= d (the % :description))
                                        (= t (get-in % [:incidence/facts :ripo/t])))
                                  (of-kind blocks :ripo/valid-at)))]
    (vec
     (concat
      (keep (fn [b] (when-let [e (relation-error b)] (assoc e :block b))) blocks)
      (for [t (of-kind blocks :ripo/transition)
            :let [d0 (the t :from) d1 (the t :to)
                  {t0 :ripo/t0 t1 :ripo/t1} (:incidence/facts t)]
            problem [(when (empty? (filter (referents d1) (referents d0)))
                       :ripo/transition-without-shared-referent)
                     (when-not (and (valid-at? d0 t0) (valid-at? d1 t1))
                       :ripo/transition-not-valid-at-its-times)]
            :when problem]
        {:problem problem :block t})))))

;; ── individual view ─────────────────────────────────────────────────────────

(defn individual-view
  "Individuals as a view (KOTOBA-1012 §6). Objects are identified by
  OBSERVATION (a set of pairs over the model's carrier, e.g. its bisimulation)
  and joined across time by the `:ripo/continues` relations that name POLICY.
  An unbranched lineage is an individual whose key is its root class; a split
  or a merge is reported as unresolved and gets no key. The view is exact only
  when the observation is congruent for resonance; otherwise :lost lists the
  distinctions the identification erased."
  [{:keys [model observation continues policy]}]
  (let [cls (inc/classes model observation)
        witnesses (inc/congruence-witnesses model observation)
        edges (set (for [c continues
                         :when (contains? (:incidence/policies c) policy)
                         :let [a (cls (the c :from)) b (cls (the c :to))]
                         :when (and a b (not= a b))]
                     [a b]))
        succ (group-by first edges)
        pred (group-by second edges)
        nodes (set (vals cls))
        branching (fn [c] (or (< 1 (count (succ c))) (< 1 (count (pred c)))))
        unresolved (vec (for [c nodes
                              :let [s (map second (succ c)) p (map first (pred c))]
                              :when (or (< 1 (count s)) (< 1 (count p)))]
                          {:class c
                           :kind (if (< 1 (count s)) :split :merge)
                           :successors (set s) :predecessors (set p)}))
        tainted (set (for [u unresolved
                           c (concat [(:class u)] (:successors u) (:predecessors u))]
                       c))
        roots (filter #(and (empty? (pred %)) (not (tainted %))) nodes)
        chain (fn [root]
                (loop [c root acc [root]]
                  (let [[[_ nxt]] (succ c)]
                    (if (and nxt (not (tainted nxt)) (not (branching c)))
                      (recur nxt (conj acc nxt))
                      acc))))]
    {:view/kind :individual
     :view/policy policy
     :view/exact (empty? witnesses)
     :view/lost witnesses
     :view/individuals (into {} (for [r roots] [r (chain r)]))
     :view/unresolved unresolved}))

;; ── binary link view ────────────────────────────────────────────────────────

(defn link-view
  "A binary link when BLOCK has exactly two roles, one participant each, sign
  0 and multiplicity 1. Otherwise the incidence is shown as a hub object with
  one edge per endpoint, and :lost names what a two-ended link cannot hold."
  [block]
  (let [cid (incidence/incidence-cid block)
        endpoints (inc/incidence-endpoints block)
        roles (:incidence/roles block)
        plain? (every? #(and (= 0 (:inc/sign %)) (= 1 (:inc/mult %))) endpoints)]
    (if (and (= 2 (count roles)) (every? #(= 1 (count %)) (vals roles)) plain?)
      (let [[[r0 _] [r1 _]] (sort-by (comp str key) roles)]
        {:view/kind :binary-link
         :view/exact true
         :link/type (:incidence/kind block)
         :link/from (the block r0) :link/from-role r0
         :link/to (the block r1) :link/to-role r1
         :link/source cid})
      {:view/kind :binary-link
       :view/exact false
       :view/lost (cond-> #{}
                    (not= 2 (count roles)) (conj :role-symmetry)
                    (some #(not= 0 (:inc/sign %)) endpoints) (conj :sign)
                    (some #(not= 1 (:inc/mult %)) endpoints) (conj :multiplicity)
                    (some #(< 1 (count %)) (vals roles)) (conj :role-symmetry))
       :link/hub cid
       :link/edges (vec (for [e endpoints]
                          [cid (:inc/role e) (:inc/i e)]))})))

;; ── canonical view ──────────────────────────────────────────────────────────

(defn frontier
  "The blocks no other block names as a parent, as CIDs."
  [blocks]
  (let [cids (set (map incidence/incidence-cid blocks))
        named (set (mapcat :incidence/parents blocks))]
    (set (remove named cids))))

(defn canonical-view
  "One current state chosen from the parents DAG by RULE:
    {:rule :unique}                     exact only when there is one head
    {:rule :writer :writer ref :role r} heads whose role R holds WRITER
  Remaining ties are an explicit branch conflict. No clock picks a winner."
  [blocks {:keys [rule writer role] :as spec}]
  (when-not (contains? canonical-rules rule)
    (throw (ex-info "unknown canonical rule" {:problem :ripo/canonical-rule
                                              :rule rule})))
  (let [heads (frontier blocks)
        by-cid (into {} (map (juxt incidence/incidence-cid identity) blocks))
        chosen (case rule
                 :unique heads
                 :writer (set (filter #(contains? (get-in (by-cid %)
                                                          [:incidence/roles role])
                                                  writer)
                                      heads)))]
    (if (= 1 (count chosen))
      {:view/kind :canonical :view/exact true :view/rule spec
       :canonical/head (first chosen) :canonical/frontier heads}
      {:view/kind :canonical :view/exact false :view/rule spec
       :canonical/conflict chosen :canonical/frontier heads
       :view/lost #{:branches}})))

;; ── write-back ──────────────────────────────────────────────────────────────

(defn write-back
  "Turn a write through an individual view into a `:ripo/proposal` incidence
  on the base. Refused when the view is coarse, when KEY names no individual,
  or when the individual's current class holds more than one object (the
  write would not determine its target)."
  [view key change]
  (let [lineage (get-in view [:view/individuals key])
        current (last lineage)]
    (cond
      (not (:view/exact view)) {:problem :ripo/coarse-view :lost (:view/lost view)}
      (nil? lineage) {:problem :ripo/unknown-key :key key}
      (not= 1 (count current)) {:problem :ripo/non-injective-view :class current}
      :else (relation :ripo/proposal {:target (first current)}
                      {:facts {:ripo/change change}}))))
