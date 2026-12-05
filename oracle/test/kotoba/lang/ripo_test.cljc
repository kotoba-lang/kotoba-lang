(ns kotoba.lang.ripo-test
  "RIPO relations and the semantic views over the Inc base (lang/ripo.edn).
  Each view is checked exact in one case and inexact in a control that
  differs from it in one place."
  (:require [kotoba.lang.edn :as edn]
            [kotoba.lang.repo-file :as repo-file]
            [kotoba.test :refer [deftest is testing]]
            [kotoba.lang.incidence :as incidence]
            [kotoba.lang.inc :as inc]
            [kotoba.lang.ripo :as ripo]))

(def contract
  (edn/read-string (repo-file/slurp-text "lang/ripo.edn" "lang/ripo.edn")))

(deftest the-contract-and-the-implementation-agree
  (is (= ripo/version (:kotoba.lang.ripo/version contract)))
  (is (= ripo/kinds (:kinds contract)))
  (is (= ripo/canonical-rules (get-in contract [:views :canonical :rules])))
  (is (= :forbidden (get-in contract [:views :canonical :wall-clock-winner]))))

(defn uri [s] (incidence/typed-ref :uri (str "https://example.test/" s)))
(defn did [s] (incidence/typed-ref :did (str "did:key:z6Mk" s)))

;; Policies are named by CID; any incidence CID serves as one here.
(def policy-p
  (incidence/incidence-cid
   (incidence/incidence :ripo/policy-text {:author #{(did "owner")}}
                        {:facts {:text "same body, gaps under a day"}})))
(def policy-q
  (incidence/incidence-cid
   (incidence/incidence :ripo/policy-text {:author #{(did "owner")}}
                        {:facts {:text "same name"}})))

(defn continues [from to t0 t1 policy]
  (ripo/relation :ripo/continues {:from from :to to}
                 {:facts {:ripo/t0 t0 :ripo/t1 t1} :policies #{policy}}))

(deftest relations-are-typed-incidences
  (let [d (uri "desc/1") p (uri "proc/1")]
    (is (nil? (ripo/relation-error
               (ripo/relation :ripo/about {:description d :referent p}))))
    (is (nil? (ripo/relation-error (continues p (uri "proc/2") 1 2 policy-p))))
    (testing "negative controls"
      (is (= :ripo/roles (:problem (ripo/relation-error
                                    (ripo/relation :ripo/about {:description d})))))
      (is (= :ripo/unknown-kind
             (:problem (ripo/relation-error
                        (ripo/relation :ripo/is-a {:description d :referent p})))))
      (is (= :ripo/continues-without-policy
             (:problem (ripo/relation-error
                        (ripo/relation :ripo/continues {:from p :to (uri "proc/2")}
                                       {:facts {:ripo/t0 1 :ripo/t1 2}})))))
      (is (= :ripo/time-does-not-increase
             (:problem (ripo/relation-error (continues p (uri "proc/2") 2 2 policy-p))))))))

(deftest transitions-describe-one-referent-at-two-valid-times
  (let [d0 (uri "desc/0") d1 (uri "desc/1") p (uri "proc/1")
        world [(ripo/relation :ripo/about {:description d0 :referent p})
               (ripo/relation :ripo/about {:description d1 :referent p})
               (ripo/relation :ripo/valid-at {:description d0} {:facts {:ripo/t 1}})
               (ripo/relation :ripo/valid-at {:description d1} {:facts {:ripo/t 2}})
               (ripo/relation :ripo/transition {:from d0 :to d1}
                              {:facts {:ripo/t0 1 :ripo/t1 2}})]]
    (is (empty? (ripo/world-errors world)))
    (testing "negative control: the second description is about another referent"
      (let [world' (assoc world 1 (ripo/relation :ripo/about
                                                 {:description d1
                                                  :referent (uri "proc/other")}))]
        (is (= [:ripo/transition-without-shared-referent]
               (mapv :problem (ripo/world-errors world'))))))))

;; Referents v1..v3 continue under policy P; w1 splits into w2 and w3.
(def vs (mapv #(uri (str "v" %)) [1 2 3]))
(def ws (mapv #(uri (str "w" %)) [1 2 3]))
(def u (uri "u"))

(defn ref-model [objects boundary resonance]
  (inc/model {:carrier (set objects)
              :type (zipmap objects (repeat :uri))
              :boundary boundary
              :resonance resonance}))

(def objects (concat vs ws [u]))
(def lineage
  [(continues (vs 0) (vs 1) 1 2 policy-p)
   (continues (vs 1) (vs 2) 2 3 policy-p)
   (continues (ws 0) (ws 1) 1 2 policy-p)
   (continues (ws 0) (ws 2) 1 2 policy-p)
   (continues u (vs 0) 0 1 policy-q)])

(defn identity-rel [m] (set (for [i (:inc/carrier m)] [i i])))

(deftest individuals-are-a-view-with-a-policy
  (let [m (ref-model objects {} #{})
        view (ripo/individual-view {:model m :observation (identity-rel m)
                                    :continues lineage :policy policy-p})]
    (is (true? (:view/exact view)))
    (is (= {#{(vs 0)} [#{(vs 0)} #{(vs 1)} #{(vs 2)}]}
           (select-keys (:view/individuals view) [#{(vs 0)}])))
    (testing "a split gets no key: two successors are not forced into one"
      (is (= [{:class #{(ws 0)} :kind :split
               :successors #{#{(ws 1)} #{(ws 2)}} :predecessors #{}}]
             (:view/unresolved view)))
      (is (not-any? #(contains? (:view/individuals view) %)
                    [#{(ws 0)} #{(ws 1)} #{(ws 2)}])))
    (testing "another policy draws another lineage over the same base"
      (let [view-q (ripo/individual-view {:model m :observation (identity-rel m)
                                          :continues lineage :policy policy-q})]
        (is (= [#{u} #{(vs 0)}] (get-in view-q [:view/individuals #{u}])))))))

(defn identify
  "The identity on M's carrier, plus A ~ B: an observation that cannot tell
  A from B."
  [m a b]
  (into (identity-rel m) [[a b] [b a]]))

(deftest a-coarse-observation-makes-a-coarse-view
  ;; An observation identifies u with v3, but only v3 resonates with w2 to w3:
  ;; identifying them loses that distinction.
  (let [exact-model (ref-model objects {} #{})
        coarse-model (ref-model objects {} #{[(vs 2) (ws 1) (ws 2)]})]
    (is (true? (:view/exact (ripo/individual-view
                             {:model exact-model
                              :observation (identify exact-model u (vs 2))
                              :continues lineage :policy policy-p}))))
    (let [view (ripo/individual-view {:model coarse-model
                                      :observation (identify coarse-model u (vs 2))
                                      :continues lineage :policy policy-p})]
      (is (false? (:view/exact view)))
      (is (= #{#{u (vs 2)}} (set (map (comp first :classes) (:view/lost view)))))
      (is (= :ripo/coarse-view
             (:problem (ripo/write-back view #{(vs 0)} {:status :done})))))))

(deftest bisimulation-is-one-observation-among-others
  ;; With empty boundaries every :uri object looks alike, so the greatest
  ;; bisimulation identifies them all and the lineage collapses.
  (let [m (ref-model objects {} #{})
        view (ripo/individual-view {:model m :observation (inc/bisimulation m)
                                    :continues lineage :policy policy-p})]
    (is (= 1 (count (distinct (vals (inc/classes m (inc/bisimulation m)))))))
    (is (empty? (:view/unresolved view)))
    (is (= [[(set objects)]] (vec (vals (:view/individuals view)))))))

(deftest writes-through-a-view-become-proposals-only-when-injective
  (let [m (ref-model objects {} #{})
        view (ripo/individual-view {:model m :observation (identity-rel m)
                                    :continues lineage :policy policy-p})
        proposal (ripo/write-back view #{(vs 0)} {:status :done})]
    (is (nil? (ripo/relation-error proposal)))
    (is (= :ripo/proposal (:incidence/kind proposal)))
    (is (= (vs 2) (ripo/the proposal :target)) "the write targets the current object")
    (is (= :ripo/unknown-key
           (:problem (ripo/write-back view #{(ws 1)} {:status :done}))))
    (testing "negative control: the current class holds two objects"
      (let [view' (ripo/individual-view {:model m :observation (identify m u (vs 2))
                                         :continues lineage :policy policy-p})]
        (is (true? (:view/exact view')))
        (is (= [#{(vs 0)} #{(vs 1)} #{u (vs 2)}]
               (get-in view' [:view/individuals #{(vs 0)}])))
        (is (= :ripo/non-injective-view
               (:problem (ripo/write-back view' #{(vs 0)} {:status :done}))))))))

(deftest links-are-binary-only-when-the-relation-is
  (let [alice (did "alice") bob (did "bob")
        knows (incidence/incidence :social/knows {:a #{alice} :b #{bob}} {})
        view (ripo/link-view knows)]
    (is (true? (:view/exact view)))
    (is (= [alice bob] [(:link/from view) (:link/to view)]))
    (testing "negative control: a third role makes a hub"
      (let [view' (ripo/link-view
                   (incidence/incidence :social/introduced
                                        {:a #{alice} :b #{bob} :by #{(did "carol")}} {}))]
        (is (false? (:view/exact view')))
        (is (contains? (:view/lost view') :role-symmetry))
        (is (= 3 (count (:link/edges view'))))))
    (testing "negative control: a signed endpoint is not a plain link"
      (let [view' (ripo/link-view
                   (incidence/incidence :social/knows {:a #{alice} :b #{bob}}
                                        {:facts {:inc/signs {:b -1}}}))]
        (is (false? (:view/exact view')))
        (is (contains? (:view/lost view') :sign))))))

(deftest one-canonical-state-is-a-chosen-head
  (let [alice (did "alice") bob (did "bob")
        root (incidence/incidence :doc/version {:author #{alice}} {:facts {:n 0}})
        cid incidence/incidence-cid
        by-alice (incidence/incidence :doc/version {:author #{alice}}
                                      {:facts {:n 1} :parents #{(cid root)}})
        by-bob (incidence/incidence :doc/version {:author #{bob}}
                                    {:facts {:n 1} :parents #{(cid root)}})]
    (is (= (cid by-alice)
           (:canonical/head (ripo/canonical-view [root by-alice] {:rule :unique}))))
    (testing "a fork is an explicit conflict under :unique"
      (let [view (ripo/canonical-view [root by-alice by-bob] {:rule :unique})]
        (is (false? (:view/exact view)))
        (is (= #{(cid by-alice) (cid by-bob)} (:canonical/conflict view)))))
    (testing "a single-writer rule chooses, and says so"
      (let [view (ripo/canonical-view [root by-alice by-bob]
                                      {:rule :writer :writer alice :role :author})]
        (is (true? (:view/exact view)))
        (is (= (cid by-alice) (:canonical/head view)))))
    (is (thrown? #?(:clj Exception :cljs :default)
                 (ripo/canonical-view [root] {:rule :latest-timestamp})))))
