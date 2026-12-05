(ns kotoba.lang.inc-test
  "Inc over finite models (lang/inc.edn). Every judgment has a positive case
  and a negative control that differs from it in one place."
  (:require [kotoba.lang.edn :as edn]
            [kotoba.lang.repo-file :as repo-file]
            [kotoba.test :refer [deftest is testing]]
            [kotoba.lang.incidence :as incidence]
            [kotoba.lang.inc :as inc]))

(def contract
  (edn/read-string (repo-file/slurp-text "lang/inc.edn" "lang/inc.edn")))

(deftest the-contract-and-the-implementation-agree
  (is (= inc/version (:kotoba.lang.inc/version contract)))
  (is (= inc/model-fields (get-in contract [:model :fields])))
  (is (= inc/endpoint-fields (get-in contract [:model :endpoint :fields])))
  (is (= inc/signs (get-in contract [:model :endpoint :sign])))
  (is (= inc/default-sign (get-in contract [:from-incidences :default-sign])))
  (is (= inc/default-mult (get-in contract [:from-incidences :default-mult])))
  (is (= inc/sign-facts-key (get-in contract [:from-incidences :sign-facts-key])))
  (is (= inc/mult-facts-key (get-in contract [:from-incidences :mult-facts-key])))
  (is (contains? (:not-claimed contract) :incidence-payload-change)))

;; Two agents a and a2 that look the same from their boundaries (each refers
;; to x in role :member), a resource b, and an outcome c.
(def base
  {:carrier #{:a :a2 :b :c :x}
   :type {:a :agent :a2 :agent :b :resource :c :outcome :x :group}
   :boundary {:a [(inc/endpoint :x :member)]
              :a2 [(inc/endpoint :x :member)]}})

(deftest the-model-shape-fails-closed
  (is (nil? (inc/model-error (inc/model base))))
  (testing "a direct boundary self-reference is refused"
    (is (= :inc/direct-self-reference
           (:problem (inc/model-error
                      (inc/model (assoc-in base [:boundary :x]
                                           [(inc/endpoint :x :member)])))))))
  (testing "an endpoint outside the carrier is refused"
    (is (= :inc/endpoint-outside-carrier
           (:problem (inc/model-error
                      (inc/model (assoc-in base [:boundary :b]
                                           [(inc/endpoint :nowhere :r)])))))))
  (testing "a sign outside {-1 0 1} and a zero multiplicity are refused"
    (is (= :inc/endpoint-sign
           (:problem (inc/model-error
                      (inc/model (assoc-in base [:boundary :b]
                                           [(inc/endpoint :x :r 2 1)]))))))
    (is (= :inc/endpoint-mult
           (:problem (inc/model-error
                      (inc/model (assoc-in base [:boundary :b]
                                           [(inc/endpoint :x :r 0 0)])))))))
  (testing "an untyped object is refused"
    (is (= :inc/untyped-object
           (:problem (inc/model-error
                      (inc/model (update base :type dissoc :c))))))))

(deftest bisimulation-follows-boundaries
  (let [m (inc/model base)]
    (is (inc/approx-eq? m :a :a2))
    (is (inc/bisimilar? m :a :a2))
    (is (not (inc/bisimilar? m :a :b)) "different types are never related")
    (testing "negative control: a different role separates them"
      (let [m' (inc/model (assoc-in base [:boundary :a2]
                                    [(inc/endpoint :x :leader)]))]
        (is (not (inc/bisimilar? m' :a :a2)))))
    (testing "negative control: a different multiplicity separates them"
      (let [m' (inc/model (assoc-in base [:boundary :a2]
                                    [(inc/endpoint :x :member 0 2)]))]
        (is (not (inc/bisimilar? m' :a :a2)))))
    (testing "relation is followed, not names: distinct but bisimilar targets"
      (let [m' (inc/model {:carrier #{:p :q :x :y}
                           :type {:p :t :q :t :x :g :y :g}
                           :boundary {:p [(inc/endpoint :x :r)]
                                      :q [(inc/endpoint :y :r)]}})]
        (is (inc/bisimilar? m' :x :y))
        (is (inc/bisimilar? m' :p :q))
        (is (not (inc/approx-eq? m' :p :q)) "approxEq compares references")))
    (testing "matching is both ways, not a bijection"
      (let [m' (inc/model {:carrier #{:p :q :x}
                           :type {:p :t :q :t :x :g}
                           :boundary {:p [(inc/endpoint :x :r)]
                                      :q [(inc/endpoint :x :r)
                                          (inc/endpoint :x :r)]}})]
        (is (inc/bisimilar? m' :p :q))))))

(deftest resonance-descends-exactly-iff-congruent
  (testing "only a resonates with b to c: the bisimulation is too coarse"
    (let [m (inc/model (assoc base :resonance #{[:a :b :c]}))
          rel (inc/bisimulation m)
          result (inc/descend m rel)]
      (is (false? (inc/congruent? m rel)))
      (is (false? (:inc/exact result)))
      (is (= [{:classes [#{:a :a2} #{:b} #{:c}]
               :resonant [:a :b :c]
               :not-resonant [:a2 :b :c]}]
             (:inc/witnesses result)))))
  (testing "positive control: a2 resonates the same way, so it descends"
    (let [m (inc/model (assoc base :resonance #{[:a :b :c] [:a2 :b :c]}))
          rel (inc/bisimulation m)
          result (inc/descend m rel)]
      (is (true? (inc/congruent? m rel)))
      (is (true? (:inc/exact result)))
      (is (= #{[#{:a :a2} #{:b} #{:c}]} (:inc/resonance result)))))
  (testing "the identity relation is always congruent"
    (let [m (inc/model (assoc base :resonance #{[:a :b :c]}))
          id (set (for [i (:inc/carrier m)] [i i]))]
      (is (true? (inc/congruent? m id))))))

;; Natural-number addition below 4 as resonance: m + n = k.
(def nat
  (let [ns [0 1 2 3]]
    (inc/model {:carrier (set ns)
                :type (zipmap ns (repeat :nat))
                :resonance (set (for [m ns n ns :when (< (+ m n) 4)]
                                  [m n (+ m n)]))})))

(deftest selection-functionality-and-associativity
  (is (inc/functional? nat) "addition is a single-valued special case")
  (is (inc/associative? nat))
  (testing "negative control: a second mode for one pair"
    (let [m (update nat :inc/resonance conj [1 1 3])]
      (is (not (inc/functional? m)))
      (is (= #{2 3} (inc/modes m 1 1)))))
  (testing "negative control: an interaction whose two parenthesizations differ"
    (let [m (inc/model {:carrier #{:a :b :c}
                        :type {:a :t :b :t :c :t}
                        :resonance #{[:a :a :b] [:b :a :c]}})]
      (is (not (inc/associative? m)))
      (is (some #{{:inputs [:a :a :a] :outcome :c :left true :right false}}
                (inc/non-associative-witnesses m)))))
  (testing "a selection must resonate"
    (let [ok (assoc nat :inc/selected {[1 1] 2})
          bad (assoc nat :inc/selected {[1 1] 3})]
      (is (empty? (inc/unsound-selections ok)))
      (is (nil? (inc/model-error ok)))
      (is (= [{:pair [1 1] :mode 3}] (inc/unsound-selections bad)))
      (is (= :inc/selected-mode-not-resonant (:problem (inc/model-error bad)))))))

(deftest translations-say-what-they-lose-and-add
  (testing "identity preserves and reflects"
    (let [r (inc/translation-report nat nat identity)]
      (is (true? (:inc/preserves r)))
      (is (true? (:inc/reflects r)))
      (is (empty? (:inc/added r)))))
  (testing "parity: preserves addition, does not reflect it, and adds nothing"
    (let [parity (inc/model {:carrier #{:even :odd}
                             :type {:even :nat :odd :nat}
                             :resonance #{[:even :even :even] [:even :odd :odd]
                                          [:odd :even :odd] [:odd :odd :even]}})
          f #(if (even? %) :even :odd)
          r (inc/translation-report nat parity f)]
      (is (true? (:inc/preserves r)))
      (is (false? (:inc/reflects r)))
      (is (some #{[0 0 2]} (:inc/reflection-failures r))
          "0 + 0 = 2 holds in parity but not in nat")))
  (testing "negative control: a target missing a mode does not preserve"
    (let [r (inc/translation-report nat
                                    (update nat :inc/resonance disj [1 1 2])
                                    identity)]
      (is (false? (:inc/preserves r)))
      (is (= [[1 1 2]] (:inc/preservation-failures r))))))

(def alice (incidence/typed-ref :did "did:key:z6Mkalice"))
(def room (incidence/typed-ref :uri "https://example.test/rooms/a"))

(deftest incidences-read-as-a-model-without-changing-their-payload
  (let [online (incidence/incidence :presence/online
                                    {:room #{room} :participant #{alice}}
                                    {:facts {:note "first"}})
        again (incidence/incidence :presence/online
                                   {:room #{room} :participant #{alice}}
                                   {:facts {:note "second"}})
        leaving (incidence/incidence :presence/online
                                     {:room #{room} :participant #{alice}}
                                     {:facts {:inc/signs {:participant -1}}})
        m (inc/from-incidences [online again leaving])
        cid incidence/incidence-cid]
    (is (nil? (inc/model-error m)))
    (is (nil? (incidence/incidence-error leaving))
        "sign lives in facts; the closed incidence shape still holds")
    (is (not= (cid online) (cid again)) "content identity differs")
    (is (inc/bisimilar? m (cid online) (cid again))
        "observational identity follows the boundary, not the facts")
    (is (not (inc/bisimilar? m (cid online) (cid leaving)))
        "negative control: an opposite sign is observed")
    (is (= :did (inc/type-of m alice)))
    (is (= [] (inc/boundary-of m alice)))))
