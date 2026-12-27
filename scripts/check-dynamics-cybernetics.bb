#!/usr/bin/env bb
;; Self-contained verifier for KOTOBA-1099:
;;   lang/compat/dynamics/{core,xmile,cybernetics}.kotoba <-> JUN-1876
;;   (awai.cybernetics-feedback.v1) + JUN-1250 delay-gain stability rules.
;;
;; Zero external deps. Prints exact assertion count and exits 0 iff 0 failures.
;; usage: bb scripts/check-dynamics-cybernetics.bb

(ns check-dynamics-cybernetics
  (:require [clojure.string :as str]))

(def checks (atom 0))
(def failures (atom []))

(defn check! [label ok? detail]
  (swap! checks inc)
  (when-not ok?
    (swap! failures conj {:label label :detail detail})
    (println (str "FAIL\t" label "\t" detail))))

(defn check= [label expected actual]
  (check! label (= expected actual) (str "expected=" (pr-str expected) " actual=" (pr-str actual))))

(defn check-authority! [prefix m]
  (check= (str prefix ":proposalOnly") true (:proposalOnly m))
  (check= (str prefix ":grantsAuthority") false (:grantsAuthority m))
  (check= (str prefix ":dataEqualsAuthority") false (:dataEqualsAuthority m)))

(defn extract-core-defs! []
  (let [target-ns (create-ns 'dynamics-check.core-extract)
        wanted #{'meadows-bands 'band-weight 'leverage-score 'loop*}
        text (slurp "lang/compat/dynamics/core.kotoba")
        reader (java.io.PushbackReader. (java.io.StringReader. text))]
    (binding [*ns* target-ns]
      (refer-clojure)
      (loop []
        (let [form (try (read {:eof ::eof} reader)
                        (catch Exception _ ::skip))]
          (cond
            (= form ::eof) nil
            (= form ::skip) (recur)
            (and (seq? form)
                 ('#{def defn} (first form))
                 (contains? wanted (second form)))
            (do (eval form) (recur))
            :else (recur)))))
    target-ns))

(defn public-defs [path]
  (set (map second (re-seq #"\((?:defn|def)\s+([^\s\[\(]+)" (slurp path)))))

(defn main []
  (load-file "lang/compat/dynamics/cybernetics.kotoba")
  (load-file "lang/compat/dynamics/xmile.kotoba")
  (let [core-ns (extract-core-defs!)
        cyber-ns (find-ns 'dynamics.cybernetics)
        xmile-ns (find-ns 'dynamics.xmile)
        kv #(deref (ns-resolve core-ns %))
        cv #(deref (ns-resolve cyber-ns %))
        xv #(deref (ns-resolve xmile-ns %))
        core-defs (public-defs "lang/compat/dynamics/core.kotoba")
        xmile-defs (public-defs "lang/compat/dynamics/xmile.kotoba")
        cyber-defs (public-defs "lang/compat/dynamics/cybernetics.kotoba")
        cyber-src (slurp "lang/compat/dynamics/cybernetics.kotoba")]

    ;; 1. Structural surface & portability guards
    (doseq [sym ["meadows-bands" "band-weight" "leverage-score" "stock" "flow" "loop*"
                 "loop-structural-strength" "loop-archetypes"]]
      (check! (str "core-export:" sym) (contains? core-defs sym) "missing"))
    (doseq [sym ["acquisition-model" "percentage-rate-model" "bass-diffusion-model"
                 "crossing-year" "project" "delay-builtin-orders"
                 "delay-spec->steps" "delay-steps-metadata"]]
      (check! (str "xmile-export:" sym) (contains? xmile-defs sym) "missing"))
    (doseq [sym ["schema-version" "meadows-band-table" "meadows-token-table"
                 "meadows-token->band" "meadows-band->cybernetics"
                 "evaluate-stability" "cybernetics-contract" "to-cybernetics-payload"]]
      (check! (str "cyber-export:" sym) (contains? cyber-defs sym) "missing"))
    (check! "cyber-no-reader-cond" (not (str/includes? cyber-src "#?(")) "unexpected #?(")
    (check! "cyber-no-inf-literal" (not (str/includes? cyber-src "##Inf")) "unexpected ##Inf")
    (check! "cyber-no-nan-literal" (not (str/includes? cyber-src "##NaN")) "unexpected ##NaN")

    ;; 2. Parity with dynamics.core/meadows-bands + legacy compat
    (let [core-bands (kv 'meadows-bands)
          cyber-bands (cv 'meadows-band-table)
          leverage-score (kv 'leverage-score)
          loop-fn (kv 'loop*)]
      (check= "meadows-band-keys" (set (keys core-bands)) (set (keys cyber-bands)))
      (doseq [[band spec] core-bands]
        (check= (str "band-tiers:" band) (:tiers spec) (:tiers (get cyber-bands band)))
        (check= (str "band-weight:" band) (:weight spec) (:weight (get cyber-bands band)))
        (check= (str "band-label:" band) (:label spec) (:label (get cyber-bands band))))
      (let [tap (leverage-score {:band :band/B :tractability 0.5
                                 :pool-size 1000 :conversion-rate nil})]
        (check= "legacy-leverage-base-score" 3.5 (:base-score tap))
        (check= "legacy-leverage-uncomputable" :uncomputable-until-measured (:expected-yield tap)))
      (let [l (loop-fn {:id :f2 :kind :balancing :gain :unmeasured :cycle-time-days 14})]
        (check= "legacy-loop-type" :loop (:dynamics/type l))
        (check= "legacy-loop-gain" :unmeasured (:gain l))))

    ;; 3. Meadows mapping positive + negative controls
    (let [token->band (cv 'meadows-token->band)
          band->cyber (cv 'meadows-band->cybernetics)
          token-table (cv 'meadows-token-table)]
      (check= "token-count" 12 (count token-table))
      (doseq [[tok {:keys [dynamics-band]}] token-table]
        (check= (str "token->band:" tok) dynamics-band (token->band tok))
        (check= (str "band->cyber-token:" tok) tok (:primary-token (band->cyber tok))))
      (check= "code-A" :band/A (token->band "A"))
      (check= "invalid-token-nil" nil (token->band "L99-invalid"))
      (check= "invalid-band-nil" nil (band->cyber :band/Z))
      (check= "band-E-default" "L12-parameters" (:primary-token (band->cyber :band/E)))
      (check= "band-C-unknown-polarity" :unmeasured (:primary-token (band->cyber :band/C)))
      (check= "band-C-balancing" "L8-balancing-loop"
              (:primary-token (band->cyber :band/C {:polarity :balancing})))
      (check= "band-C-reinforcing" "L7-reinforcing-loop"
              (:primary-token (band->cyber :band/C {:polarity :reinforcing})))
      (check= "band-C-mismatched-token" :unmeasured
              (:primary-token (band->cyber :band/C {:meadows-token "L12-parameters"}))))

    ;; 4. JUN-1250 stability controls
    (let [eval-stab (cv 'evaluate-stability)
          loop-fn (kv 'loop*)
          stable (eval-stab {:polarity :balancing :delay-steps 1 :loop-gain 0.5})
          edge (eval-stab {:polarity :balancing :delay-steps 2 :loop-gain 0.5})
          over (eval-stab {:polarity :balancing :delay-steps 3 :loop-gain 0.4})
          ovf (eval-stab {:polarity :balancing :delay-steps 1e200 :loop-gain 1e200})]
      (check= "stable-status" :bounded-stable (:status stable))
      (check= "stable-product" 0.5 (:product stable))
      (check-authority! "stable" stable)
      (check= "edge-oscillation" :oscillation-risk (:status edge))
      (check= "edge-product" 1.0 (:product edge))
      (check= "over-oscillation" :oscillation-risk (:status over))
      (check= "overflow-oscillation" :oscillation-risk (:status ovf))
      (check= "overflow-product-unmeasured" :unmeasured (:product ovf))
      (check= "reinforcing-unstable" :unstable-sign
              (:status (eval-stab {:polarity :reinforcing :delay-steps 1 :loop-gain 0.2})))
      (check= "reinforcing-no-params" :unstable-sign
              (:status (eval-stab {:polarity :reinforcing})))
      (check= "non-balancing-unstable" :unstable-sign
              (:status (eval-stab {:polarity :non-balancing :delay-steps 1 :loop-gain 0.2})))
      (check= "zero-gain-unstable" :unstable-sign
              (:status (eval-stab {:polarity :balancing :delay-steps 1 :loop-gain 0})))
      (check= "neg-gain-unstable" :unstable-sign
              (:status (eval-stab {:polarity :balancing :delay-steps 1 :loop-gain -0.2})))
      (doseq [bad [nil :unmeasured ##NaN ##Inf ##-Inf "0.5"]]
        (let [rd (eval-stab {:polarity :balancing :delay-steps bad :loop-gain 0.5})
              rg (eval-stab {:polarity :balancing :delay-steps 1 :loop-gain bad})]
          (check= (str "bad-delay:" (pr-str bad)) :unverified (:status rd))
          (check= (str "bad-delay-val:" (pr-str bad)) :unmeasured (:delay-steps rd))
          (check= (str "bad-gain:" (pr-str bad)) :unverified (:status rg))
          (check= (str "bad-gain-val:" (pr-str bad)) :unmeasured (:loop-gain rg))))
      (check= "unknown-polarity" :unverified
              (:status (eval-stab {:polarity :unknown :delay-steps 1 :loop-gain 0.5})))
      (check= "zero-delay" :unverified
              (:status (eval-stab {:polarity :balancing :delay-steps 0 :loop-gain 0.5})))
      (check= "neg-delay" :unverified
              (:status (eval-stab {:polarity :balancing :delay-steps -1 :loop-gain 0.5})))
      (check= "core-loop-unmeasured-gain" :unverified
              (:status (eval-stab (loop-fn {:id :f2 :kind :balancing :gain :unmeasured})))))

    ;; 5. Contract & payload projection controls
    (let [contract ((cv 'cybernetics-contract))
          to-payload (cv 'to-cybernetics-payload)
          leverage-score (kv 'leverage-score)
          hostile (to-payload {:id :hostile :band :band/C :polarity :balancing
                               :delay-steps 1 :loop-gain 0.5 :target 10 :measured 8
                               :proposalOnly false :grantsAuthority true
                               :dataEqualsAuthority true :maxStartsWhenHeld 10})
          held (to-payload {:band :band/D :polarity :balancing :delay-steps 1
                            :loop-gain 0.5 :target 10 :measured 8 :hold true})
          crt (to-payload {:band :band/D :polarity :balancing :delay-steps 1
                           :loop-gain 0.5 :target 10 :measured 8 :crt-changed true})
          owner (to-payload {:band :band/D :polarity :balancing :delay-steps 1
                             :loop-gain 0.5 :target 10 :measured 8 :requires-owner true})
          bad-vsm (to-payload {:band :band/D :polarity :balancing :delay-steps 1
                               :loop-gain 0.5 :target 10 :measured 8 :vsm-layer "S9-unknown"})
          tap (to-payload (leverage-score {:band :band/B :tractability 0.5
                                           :pool-size 1000 :conversion-rate nil}))]
      (check= "contract-schema" "awai.cybernetics-feedback.v1" (:schema contract))
      (check-authority! "contract" contract)
      (check-authority! "hostile" hostile)
      (check= "hostile-max-held" 0 (:maxStartsWhenHeld hostile))
      (check= "hostile-preserve-trees" true (:preserveFourTreeState hostile))
      (check= "hostile-eligible" :eligible-for-bounded-proposal (:decisionHint hostile))
      (check= "hostile-starts-unmeasured" :unmeasured (:maxStartsProposal hostile))
      (check= "held-decision" :hold (:decisionHint held))
      (check= "held-starts" 0 (:maxStartsProposal held))
      (check= "crt-decision" :hold (:decisionHint crt))
      (check= "owner-vsm" "S5-owner-gate" (:vsmLayer owner))
      (check= "owner-decision" :hold (:decisionHint owner))
      (check= "bad-vsm-decision" :hold (:decisionHint bad-vsm))
      (check= "bad-vsm-value" :unmeasured (:vsmLayer bad-vsm))
      (check= "tap-expected-yield" :uncomputable-until-measured (:expectedYield tap))
      (check= "tap-decision" :hold (:decisionHint tap))
      (check-authority! "tap" tap))

    ;; 6. XMILE delay metadata & composition
    (let [acq (xv 'acquisition-model)
          steps-fn (xv 'delay-spec->steps)
          meta-fn (xv 'delay-steps-metadata)
          to-payload (cv 'to-cybernetics-payload)
          fake-ns {:model (fn [nm opts] (merge {:xmile/name nm :xmile/variables {}} opts))
                   :sim-specs (fn [a b opts] (merge {:xmile/start a :xmile/stop b} opts))
                   :aux (fn [nm eqn] {:xmile/kind :aux :xmile/name nm :xmile/eqn eqn})
                   :flow (fn [nm eqn] {:xmile/kind :flow :xmile/name nm :xmile/eqn eqn})
                   :stock (fn [nm eqn opts] (merge {:xmile/kind :stock :xmile/name nm :xmile/eqn eqn} opts))
                   :add-variable (fn [m v] (assoc-in m [:xmile/variables (:xmile/name v)] v))}
          acq-md (meta-fn (acq fake-ns {:name "funnel" :inflow-rate 10 :conversion-rate 0.1
                                        :initial-stock 0 :sim-days 30}))
          d3 (meta-fn {:delay-time 6.0 :dt 2.0 :delay-kind :delay3})
          composed (to-payload {:band :band/D :polarity :balancing :loop-gain 0.4 :xmile-delay d3})
          no-dt (meta-fn {:delay-time 6.0})
          multi (meta-fn {:xmile/sim-specs {:xmile/dt 1.0}
                          :xmile/variables {"A" {:xmile/kind :stock :xmile/delay-time 2.0}
                                            "B" {:xmile/kind :stock :xmile/delay-time 4.0}}})
          conveyor (meta-fn {:xmile/sim-specs {:xmile/dt 2.0}
                             :xmile/variables {"Pipe" {:xmile/kind :stock
                                                       :xmile/stock-type :conveyor
                                                       :xmile/transit-time 6.0}}})
          eqn-only (meta-fn {:xmile/sim-specs {:xmile/dt 1.0}
                             :xmile/variables {"Out" {:xmile/kind :aux
                                                      :xmile/eqn "DELAY3(Inflow, 6)"}}})]
      (check= "xmile-steps-valid" 3.0 (steps-fn 6.0 2.0))
      (check= "xmile-steps-zero-dt" :unmeasured (steps-fn 6.0 0.0))
      (check= "xmile-steps-neg-delay" :unmeasured (steps-fn -6.0 2.0))
      (check= "xmile-steps-nan" :unmeasured (steps-fn ##NaN 2.0))
      (check= "acq-delay-unmeasured" :unmeasured (:delay-steps acq-md))
      (check= "acq-delay-reason" :delay-unspecified (:reason acq-md))
      (check-authority! "acq-md" acq-md)
      (check= "d3-steps" 3.0 (:delay-steps d3))
      (check= "d3-order" 3 (:order d3))
      (check= "d3-composed-status" :oscillation-risk (:stabilityStatus composed))
      (check= "d3-composed-product-exact" (* 3.0 0.4) (:stabilityProduct composed))
      (check! "d3-composed-product-approx"
              (< (Math/abs (- 1.2 (:stabilityProduct composed))) 1e-12)
              (str "actual=" (pr-str (:stabilityProduct composed))))
      (check= "no-dt-reason" :dt-unspecified (:reason no-dt))
      (check= "multi-reason" :multiple-delay-variables-topology-unspecified (:reason multi))
      (check= "conveyor-steps" 3.0 (:delay-steps conveyor))
      (check= "eqn-only-reason" :delay-expression-unmeasured (:reason eqn-only))
      (check= "eqn-only-constructs" ["DELAY3"] (:constructs (first (:detected-delay-constructs eqn-only))))))

  (println (str "CHECKS\t" @checks "\tFAILURES\t" (count @failures)))
  (if (seq @failures) 1 0))

(System/exit (main))
