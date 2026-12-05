(ns kotoba.lang.ripo-kinetic-test
  "Kinetic actions as mode selection, and dynamic handlers over worlds
  (lang/ripo-kinetic.edn). Every refusal is a one-change negative control of
  an admitted case."
  (:require [kotoba.lang.edn :as edn]
            [kotoba.lang.repo-file :as repo-file]
            [kotoba.test :refer [deftest is testing]]
            [kotoba.lang.incidence :as incidence]
            [kotoba.lang.inc :as inc]
            [kotoba.lang.ripo-kinetic :as k]))

(def contract
  (edn/read-string (repo-file/slurp-text "lang/ripo-kinetic.edn"
                                         "lang/ripo-kinetic.edn")))

(deftest the-contract-and-the-implementation-agree
  (is (= k/version (:kotoba.lang.ripo-kinetic/version contract)))
  (is (= k/kinds (:kinds contract)))
  (is (= k/selection-rules (get-in contract [:admission :selection-rules])))
  (is (= k/handlers (set (keys (:handlers contract)))))
  (is (= k/scenario-key (get-in contract [:handlers :scenario :marks]))))

(defn uri [s] (incidence/typed-ref :uri (str "https://example.test/" s)))
(def alice (incidence/typed-ref :did "did:key:z6Mkalice"))
(def mallory (incidence/typed-ref :did "did:key:z6Mkmallory"))

(def tender (uri "tender/1"))
(def review (uri "review/1"))
(def approved (uri "state/approved"))
(def rejected (uri "state/rejected"))
(def archived (uri "state/archived"))

;; Reviewing a tender admits two modes: approve or reject. Selection names
;; approve. Archiving is not an admissible outcome of a review.
(def model
  (inc/model {:carrier #{tender review approved rejected archived}
              :type {tender :tender review :review approved :state
                     rejected :state archived :state}
              :resonance #{[tender review approved] [tender review rejected]}
              :selected {[tender review] approved}}))

(def genesis (incidence/incidence :tender/opened {:tender #{tender}} {}))
(def w0 (k/world [genesis]))

(defn proposal [mode proposer]
  (k/propose {:action :review-tender :input tender :with review :mode mode
              :proposer proposer :parents (k/heads w0)}))

(def only-alice {:admitter alice :authorized? #(= alice (first (get-in % [:incidence/roles :proposer])))})

(deftest an-action-selects-an-admissible-mode
  (is (inc/functional? (update model :inc/resonance disj [tender review rejected])))
  (is (not (inc/functional? model)) "two outcomes: the choice is real")
  (let [r (k/run :commit model w0 [(proposal approved alice)] only-alice)
        w1 (:world r)]
    (is (= 4 (count w1)) "proposal, admission and enactment are three blocks")
    (is (= #{:kinetic/proposal :kinetic/admission :kinetic/enacted :tender/opened}
           (set (map :incidence/kind (vals w1)))))
    (is (= 1 (count (k/heads w1))))
    (is (= :kinetic/enacted (:incidence/kind (get w1 (first (k/heads w1)))))))
  (testing "the other admissible mode is also admitted under :any-resonant-mode"
    (is (:world (k/run :commit model w0 [(proposal rejected alice)] only-alice))))
  (testing "negative controls"
    (is (= :kinetic/mode-not-admissible
           (get-in (k/run :commit model w0 [(proposal archived alice)] only-alice)
                   [:refused :problem])))
    (is (= :kinetic/not-the-selected-mode
           (get-in (k/run :commit model w0 [(proposal rejected alice)]
                          (assoc only-alice :selection :selected-mode-only))
                   [:refused :problem])))
    (is (= :kinetic/unauthorized
           (get-in (k/run :commit model w0 [(proposal approved mallory)] only-alice)
                   [:refused :problem]))
        "resonance is not permission")
    (is (= :kinetic/unauthorized
           (get-in (k/run :commit model w0 [(proposal approved alice)] {:admitter alice})
                   [:refused :problem]))
        "no authority check, no admission")
    (is (= :kinetic/unknown-parent
           (:problem (k/admission-error
                      model w0
                      (k/propose {:action :review-tender :input tender :with review
                                  :mode approved :proposer alice
                                  :parents #{(incidence/incidence-cid
                                              (incidence/incidence :other {:x #{alice}} {}))}})
                      only-alice))))))

(deftest commit-is-all-or-nothing
  (let [r (k/run :commit model w0 [(proposal approved alice)
                                   (proposal archived alice)] only-alice)]
    (is (nil? (:world r)))
    (is (= :kinetic/mode-not-admissible (get-in r [:refused :problem])))
    (is (= [:admitted] (:verdicts r)))))

(deftest handlers-interpret-the-same-proposals-differently
  (let [ps [(proposal approved alice)]]
    (testing ":validate-only gives verdicts and no world"
      (is (= {:handler :validate-only :verdicts [:admissible]}
             (k/run :validate-only model w0 ps only-alice)))
      (is (= :kinetic/unauthorized
             (:problem (first (:verdicts (k/run :validate-only model w0
                                                [(proposal approved mallory)]
                                                only-alice)))))))
    (testing ":return-edits gives the blocks a commit would append"
      (let [edits (:edits (k/run :return-edits model w0 ps only-alice))]
        (is (= [:kinetic/proposal :kinetic/admission :kinetic/enacted]
               (mapv :incidence/kind edits)))
        (is (= (set (keys (:world (k/run :commit model w0 ps only-alice))))
               (into (set (keys w0)) (map incidence/incidence-cid edits))))))
    (testing ":scenario forks; the base is unchanged and the fork cannot be promoted"
      (let [s (k/run :scenario model w0 ps (assoc only-alice :scenario-id "what-if-1"))
            committed (:world (k/run :commit model w0 ps only-alice))]
        (is (= (k/heads w0) (:scenario/base s)))
        (is (= 1 (count w0)) "the base world value is untouched")
        (is (= 1 (count (k/scenario-blocks (:world s)))))
        (is (= :kinetic/scenario-not-committable
               (:problem (k/commit-world w0 (:world s)))))
        (is (empty? (k/scenario-blocks committed)))
        (is (= committed (:world (k/commit-world w0 committed))))
        (is (not= (k/heads committed) (k/heads (:world s)))
            "the scenario enactment is a different block from the real one")))
    (testing "a world that drops history is not a successor"
      (is (= :kinetic/history-dropped
             (:problem (k/commit-world w0 (k/world [(incidence/incidence :other {:x #{alice}} {})]))))))
    (is (thrown? #?(:clj Exception :cljs :default)
                 (k/run :overwrite model w0 ps only-alice)))))

(deftest replay-rebuilds-a-world-in-any-order
  (let [w1 (:world (k/run :commit model w0 [(proposal approved alice)] only-alice))
        records (vals w1)]
    (is (= w1 (:world (k/replay (reverse records)))))
    (testing "negative control: a missing parent is refused"
      (is (= :kinetic/unknown-parent
             (:problem (k/replay (remove #(= :tender/opened (:incidence/kind %))
                                         records))))))))
