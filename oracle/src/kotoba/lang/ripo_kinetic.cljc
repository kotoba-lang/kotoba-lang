(ns kotoba.lang.ripo-kinetic
  "Kinetic and dynamic layers over the Inc / RIPO base (KOTOBA-1016).

  Kinetic. An action proposes one mode of a resonance: inputs i and j, mode k,
  with k required to resonate for (i, j) in the Inc model. Proposal,
  admission and enactment are three incidences, so proposing, permitting and
  executing stay distinct. Admission takes an injected authority predicate:
  the ontology grants nothing, and a resonance is not a permission.

  Dynamic. A world is a map CID -> incidence, closed under parents. The same
  proposals are interpreted by handlers -- :commit, :validate-only,
  :return-edits, :scenario, :replay -- none of which mutates a world value.
  A scenario's enactments are marked and cannot be committed as they are.

  The normative shape is `lang/ripo-kinetic.edn`."
  (:require [kotoba.lang.incidence :as incidence]
            [kotoba.lang.inc :as inc]))

(def version 1)

(def kinds
  {:kinetic/proposal  {:roles #{:input :with :mode :proposer} :facts #{:kinetic/action}}
   :kinetic/admission {:roles #{:proposal :admitter} :facts #{}}
   :kinetic/enacted   {:roles #{:proposal :mode} :facts #{}}})

(def selection-rules #{:any-resonant-mode :selected-mode-only})

(def handlers #{:commit :validate-only :return-edits :scenario :replay})

(def scenario-key :kinetic/scenario)

(defn- the [block role] (first (get (:incidence/roles block) role)))

(defn- cid-ref [block] (incidence/typed-ref :cid (incidence/incidence-cid block)))

;; ── world ───────────────────────────────────────────────────────────────────

(defn world
  "A world from blocks. Refuses a block whose parents are not in the world."
  [blocks]
  (let [w (into {} (map (juxt incidence/incidence-cid identity) blocks))]
    (when-let [orphan (some (fn [b] (when-not (every? #(contains? w %)
                                                      (:incidence/parents b))
                                      b))
                            blocks)]
      (throw (ex-info "parent not in world" {:problem :kinetic/unknown-parent
                                             :block orphan})))
    w))

(defn heads
  "The world's frontier: CIDs no block names as a parent."
  [w]
  (let [named (set (mapcat :incidence/parents (vals w)))]
    (set (remove named (keys w)))))

(defn append [w blocks]
  (world (concat (vals w) blocks)))

;; ── kinetic ─────────────────────────────────────────────────────────────────

(defn propose
  "A proposal to realize MODE for the inputs INPUT and WITH, by PROPOSER, on
  top of PARENTS (by default the caller passes the world's heads)."
  [{:keys [action input with mode proposer parents]}]
  (incidence/incidence :kinetic/proposal
                       {:input #{input} :with #{with} :mode #{mode}
                        :proposer #{proposer}}
                       {:facts {:kinetic/action action}
                        :parents (set parents)}))

(defn- shape-error [block]
  (or (incidence/incidence-error block)
      (let [spec (get kinds (:incidence/kind block))]
        (when-not (and spec
                       (= (:roles spec) (set (keys (:incidence/roles block))))
                       (every? #(= 1 (count %)) (vals (:incidence/roles block)))
                       (every? #(contains? (:incidence/facts block) %) (:facts spec)))
          {:problem :kinetic/proposal-shape}))))

(defn admission-error
  "Why PROPOSAL may not be admitted into world W under MODEL, or nil.
  OPTS: :selection (a member of `selection-rules`, default
  :any-resonant-mode) and :authorized? (a predicate on the proposal; the
  host's capability check). Without :authorized? nothing is admitted."
  [model w proposal {:keys [selection authorized?]
                     :or {selection :any-resonant-mode}}]
  (let [i (the proposal :input) j (the proposal :with) k (the proposal :mode)]
    (or (when (not= :kinetic/proposal (:incidence/kind proposal))
          {:problem :kinetic/proposal-shape})
        (shape-error proposal)
        (when-not (every? #(contains? w %) (:incidence/parents proposal))
          {:problem :kinetic/unknown-parent})
        (when-not (inc/resonates? model i j k)
          {:problem :kinetic/mode-not-admissible
           :admissible (inc/modes model i j)})
        (when (and (= selection :selected-mode-only)
                   (not= k (inc/selected-mode model i j)))
          {:problem :kinetic/not-the-selected-mode
           :selected (inc/selected-mode model i j)})
        (when-not (and authorized? (authorized? proposal))
          {:problem :kinetic/unauthorized}))))

(defn admit
  "The admission incidence for PROPOSAL, or the refusal."
  [model w proposal admitter opts]
  (if-let [e (admission-error model w proposal opts)]
    e
    (incidence/incidence :kinetic/admission
                         {:proposal #{(cid-ref proposal)} :admitter #{admitter}}
                         {:parents #{(incidence/incidence-cid proposal)}})))

(defn enact
  "The enactment incidence: the proposal's mode, after its admission."
  ([proposal admission] (enact proposal admission {}))
  ([proposal admission facts]
   (incidence/incidence :kinetic/enacted
                        {:proposal #{(cid-ref proposal)}
                         :mode #{(the proposal :mode)}}
                        {:facts facts
                         :parents #{(incidence/incidence-cid admission)}})))

;; ── dynamic: handlers ───────────────────────────────────────────────────────

(defn- step
  "Admit and enact each proposal in order against a growing world. Returns
  {:world w' :edits [...] :verdicts [...]} or the first refusal."
  [model w proposals admitter opts facts]
  (reduce (fn [{:keys [world edits verdicts]} proposal]
            (let [w1 (append world [proposal])
                  admission (admit model w1 proposal admitter opts)]
              (if (:problem admission)
                (reduced {:refused admission :proposal proposal :verdicts verdicts})
                (let [enacted (enact proposal admission facts)
                      added [proposal admission enacted]]
                  {:world (append world added)
                   :edits (into edits added)
                   :verdicts (conj verdicts :admitted)}))))
          {:world w :edits [] :verdicts []}
          proposals))

(defn run
  "Interpret PROPOSALS against world W with HANDLER:
    :commit        the new world, or the first refusal (all or nothing)
    :validate-only one verdict per proposal; W unchanged
    :return-edits  the blocks a commit would append; W unchanged
    :scenario      a forked world whose enactments carry `:kinetic/scenario`
                   ID; W unchanged
  OPTS are admission options plus :admitter and, for :scenario, :scenario-id."
  [handler model w proposals {:keys [admitter scenario-id] :as opts}]
  (when-not (contains? (disj handlers :replay) handler)
    (throw (ex-info "unknown handler" {:problem :kinetic/handler :handler handler})))
  (case handler
    :validate-only
    {:handler handler
     :verdicts (mapv (fn [p] (or (admission-error model (append w [p]) p opts)
                                 :admissible))
                     proposals)}
    (let [facts (if (= handler :scenario) {scenario-key scenario-id} {})
          r (step model w proposals admitter opts facts)]
      (if (:refused r)
        (assoc r :handler handler)
        (case handler
          :commit {:handler handler :world (:world r)}
          :return-edits {:handler handler :edits (:edits r)}
          :scenario {:handler handler :scenario/id scenario-id
                     :scenario/base (heads w) :world (:world r)})))))

(defn scenario-blocks
  "Blocks in W that belong to a scenario."
  [w]
  (filter #(contains? (:incidence/facts %) scenario-key) (vals w)))

(defn commit-world
  "Accept a world as the next real world after BASE. Refused when it carries
  scenario enactments: a scenario is re-run under :commit, not promoted."
  [base candidate]
  (cond
    (seq (scenario-blocks candidate))
    {:problem :kinetic/scenario-not-committable
     :blocks (mapv incidence/incidence-cid (scenario-blocks candidate))}
    (not (every? #(contains? candidate %) (keys base)))
    {:problem :kinetic/history-dropped}
    :else {:world candidate}))

(defn replay
  "Rebuild a world from recorded blocks, in any order. Refuses records whose
  parents are missing."
  [records]
  (try {:world (world records)}
       (catch #?(:clj Exception :cljs :default) e
         (ex-data e))))
