#!/usr/bin/env bb
;; Reconciled kotoba/oac-ext7/v1-proposed Conformance Checker (KOTOBA-1151).
;;
;; Hosted Babashka tooling (JUN-974). Strictly additive and proposal-only;
;; does NOT modify core kotoba/oac/v1 schemas, manifests, or native gates.
;;
;; Verifies:
;;   1. lang/oac-ext7-reconciled-proposed.edn parses cleanly, is :proposed,
;;      and matches lang/typed-mts-osdk.edn [:profiles :restricted-mts :forbidden-tokens] (SSOT).
;;   2. Core kotoba/oac/v1 (invariant ...) and reconciled (transition-invariant ...)
;;      can coexist inside the same ontology module with disjoint clause shapes.
;;   3. Ext7-v0 behavioral clauses on core `invariant` fail closed with
;;      :oac-ext7/invariant-core-clause-collision.
;;   4. Inline `conformance-vector` inside an ontology module fails closed with
;;      :oac-ext7/inline-conformance-vector; sibling *_vectors.kotoba files pass.
;;   5. `ast-guard` monotonically tightens :restricted-mts; exempting or weakening
;;      a baseline token fails closed with :oac-ext7/ast-guard-weakens-restricted-mts.
;;   6. Every `state-machine` has >=1 covering `transition-invariant`, and every
;;      `capability-contract` sets :raw-bypass-forbidden true.
;;
;; Usage: bb scripts/check-oac-ext7-reconciled.bb check

(ns check-oac-ext7-reconciled
  (:require [babashka.fs :as fs]
            [clojure.edn :as edn]
            [clojure.string :as str])
  (:import [java.io PushbackReader StringReader]))

(def conf-dir "lang/oac-ext7-reconciled-conformance")
(def schema-path "lang/oac-ext7-reconciled-proposed.edn")
(def ipld-schema-path "lang/oac-ext7-reconciled-proposed.ipldsch")
(def typed-mts-ssot-path "lang/typed-mts-osdk.edn")

(def refused-single-chars #{\' \` \~ \@ \^ \\})

(defn scan-pure-form-syntax [^String src]
  (let [n (count src)]
    (loop [i 0 in-str false esc false in-comment false]
      (if (>= i n)
        (when in-str {:reason :oac/non-pure-form-syntax :detail "unterminated string"})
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
            {:reason :oac/non-pure-form-syntax :detail (str "refused token '" c "' at offset " i)}
            (= c \#)
            (let [nxt (when (< (inc i) n) (.charAt src (inc i)))]
              (if (= nxt \{)
                (recur (+ i 2) false false false)
                {:reason :oac/non-pure-form-syntax
                 :detail (str "refused dispatch '#" (or nxt "<eof>") "' at offset " i)}))
            :else (recur (inc i) false false false)))))))

(defn read-pure-forms [^String src]
  (if-let [err (scan-pure-form-syntax src)]
    {:verdict :reject :reason (:reason err) :detail (:detail err)}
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
                        :detail "bare top-level nil refused"}
              :else (recur (conj forms f))))))
      (catch Exception e
        {:verdict :reject
         :reason (or (:reason (ex-data e)) :oac/non-pure-form-syntax)
         :detail (.getMessage e)}))))

(defn clause-map [clauses]
  (reduce (fn [acc item]
            (if (and (list? item) (= 2 (count item)) (keyword? (first item)))
              (assoc acc (first item) (second item))
              acc))
          {} clauses))

(defn split-header-and-decls [body]
  [(clause-map (take-while #(and (list? %) (keyword? (first %))) body))
   (vec (drop-while #(and (list? %) (keyword? (first %))) body))])

(defn kw-id-str [id]
  (if (keyword? id)
    (if (namespace id) (str (namespace id) "/" (name id)) (name id))
    (str id)))

(def core-invariant-required #{:layer :severity :code :meaning})
(def ext7-behavioral-clauses #{:kind :target-machine :statement :temporal-mode})
(def allowed-temporal-modes #{:safety :step :bounded-liveness})
(def allowed-policy-effects #{:permit :forbid})
(def allowed-constraint-kinds #{:int-range :enum :non-empty-visible-string :const-bool})

(defn validate-ontology-module [path restricted-tokens]
  (let [parsed (read-pure-forms (slurp path))]
    (if (= :reject (:verdict parsed))
      parsed
      (let [forms (:forms parsed)
            root (first forms)]
        (cond
          (not= 1 (count forms))
          {:verdict :reject :reason :oac/invalid-module-header :detail "expected single top-level (ontology ...)"}
          (not (and (list? root) (= 'ontology (first root)) (symbol? (second root))))
          {:verdict :reject :reason :oac/invalid-module-header :detail "expected (ontology <sym> ...)"}
          :else
          (let [[hdr decls] (split-header-and-decls (drop 2 root))
                sm-kinds (or (:state-machine-kinds hdr) #{})
                ti-kinds (or (:transition-invariant-kinds hdr) #{})
                pol-conds (or (:policy-conditions hdr) #{})
                props (into #{} (comp (filter #(and (list? %) (= 'property (first %))))
                                      (map second))
                            decls)
                state-machines (atom {})
                t-invs (atom {})
                errs (atom [])
                err! (fn [reason detail] (swap! errs conj {:verdict :reject :reason reason :detail detail}))
                token-set (set restricted-tokens)]
            (doseq [d decls]
              (when (list? d)
                (let [h (first d)
                      id (second d)
                      m (clause-map (drop 2 d))]
                  (case h
                    conformance-vector
                    (err! :oac-ext7/inline-conformance-vector
                          (str "conformance-vector " id " must live in a sibling *_vectors.kotoba or *-conformance.kotoba file"))

                    invariant
                    (cond
                      (or (some #(contains? m %) ext7-behavioral-clauses)
                          (= :hard-fail (:severity m)))
                      (err! :oac-ext7/invariant-core-clause-collision
                            (str "invariant " id " uses ext7 behavioral clauses; use (transition-invariant " id " ...) instead"))
                      (not (every? #(contains? m %) core-invariant-required))
                      (err! :oac-ext7/invalid-core-invariant
                            (str "core invariant " id " missing required clauses"))
                      (not= :reject (:severity m))
                      (err! :oac-ext7/invalid-core-invariant
                            (str "core invariant " id " requires :severity :reject")))

                    state-machine
                    (let [states (set (:states m))
                          init (:initial-state m)
                          terms (:terminal-states m)]
                      (when (and (seq sm-kinds) (not (contains? sm-kinds (:kind m))))
                        (err! :oac-ext7/unknown-registry-kind (str "state-machine " id " unknown :kind " (:kind m))))
                      (when-not (contains? states init)
                        (err! :oac-ext7/invalid-state-machine (str "state-machine " id " initial-state not in states")))
                      (when-not (and (vector? terms) (seq terms) (every? states terms))
                        (err! :oac-ext7/invalid-state-machine (str "state-machine " id " terminal-state not in states")))
                      (swap! state-machines assoc id m))

                    transition-invariant
                    (do
                      (when (and (seq ti-kinds) (not (contains? ti-kinds (:kind m))))
                        (err! :oac-ext7/unknown-registry-kind (str "transition-invariant " id " unknown :kind " (:kind m))))
                      (when-not (= :hard-fail (:severity m))
                        (err! :oac-ext7/invalid-transition-invariant (str "transition-invariant " id " requires :severity :hard-fail")))
                      (when (and (contains? m :temporal-mode) (not (contains? allowed-temporal-modes (:temporal-mode m))))
                        (err! :oac-ext7/invalid-transition-invariant (str "transition-invariant " id " invalid :temporal-mode " (:temporal-mode m))))
                      (when-not (and (string? (:statement m)) (not (str/blank? (:statement m))))
                        (err! :oac-ext7/invalid-transition-invariant (str "transition-invariant " id " requires non-empty :statement")))
                      (swap! t-invs assoc id m))

                    policy-rule
                    (do
                      (when-not (contains? allowed-policy-effects (:effect m))
                        (err! :oac-ext7/invalid-policy-rule (str "policy-rule " id " invalid :effect")))
                      (when (and (seq pol-conds) (not (contains? pol-conds (:condition m))))
                        (err! :oac-ext7/unknown-registry-kind (str "policy-rule " id " unknown :condition " (:condition m)))))

                    schema-constraint
                    (do
                      (when-not (contains? props id)
                        (err! :oac-ext7/dangling-property (str "schema-constraint " id " references unknown property")))
                      (when-not (contains? allowed-constraint-kinds (:kind m))
                        (err! :oac-ext7/invalid-schema-constraint (str "schema-constraint " id " unknown :kind " (:kind m))))
                      (when (and (= :int-range (:kind m))
                                 (not (and (integer? (:min m)) (integer? (:max m)) (<= (:min m) (:max m)))))
                        (err! :oac-ext7/invalid-schema-constraint (str "schema-constraint " id " invalid int-range"))))

                    ast-guard
                    (let [banned (:banned-api m)
                          refines-baseline? (some #(and (string? banned) (str/includes? banned %)) restricted-tokens)
                          exact-baseline? (contains? token-set banned)]
                      (when (not= :error (:severity m))
                        (err! :oac-ext7/ast-guard-weakens-restricted-mts
                              (str "ast-guard " id " must declare :severity :error")))
                      (when (and (true? (:exempt m)) (or refines-baseline? exact-baseline?))
                        (err! :oac-ext7/ast-guard-weakens-restricted-mts
                              (str "ast-guard " id " cannot exempt :restricted-mts baseline token " (pr-str banned))))
                      (when (and refines-baseline? (not exact-baseline?)
                                 (not (and (= :refinement (:mode m)) (= :restricted-mts (:baseline-ref m)))))
                        (err! :oac-ext7/ast-guard-weakens-restricted-mts
                              (str "ast-guard " id " narrowing baseline token " (pr-str banned)
                                   " requires (:baseline-ref :restricted-mts) (:mode :refinement)"))))

                    capability-contract
                    (do
                      (when-not (true? (:raw-bypass-forbidden m))
                        (err! :oac-ext7/raw-bypass-forbidden
                              (str "capability-contract " id " must set :raw-bypass-forbidden true")))
                      (when-not (and (vector? (:enforces-invariants m)) (seq (:enforces-invariants m)))
                        (err! :oac-ext7/missing-transition-invariant
                              (str "capability-contract " id " must enforce >=1 transition-invariant"))))

                    nil))))

            ;; Cross-references after collecting all declarations
            (let [covered-machines (set (map :target-machine (vals @t-invs)))
                  t-inv-ids (set (map kw-id-str (keys @t-invs)))]
              (doseq [[inv-id im] @t-invs]
                (when-not (contains? @state-machines (:target-machine im))
                  (err! :oac-ext7/missing-transition-invariant
                        (str "transition-invariant " inv-id " references unknown state-machine " (:target-machine im)))))
              (doseq [[sm-id _] @state-machines]
                (when-not (contains? covered-machines sm-id)
                  (err! :oac-ext7/missing-transition-invariant
                        (str "state-machine " sm-id " has zero covering transition-invariants"))))
              (doseq [d decls
                      :when (and (list? d) (= 'capability-contract (first d)))]
                (let [m (clause-map (drop 2 d))]
                  (doseq [ref-id (:enforces-invariants m)]
                    (when-not (contains? t-inv-ids ref-id)
                      (err! :oac-ext7/missing-transition-invariant
                            (str "capability-contract " (second d) " references unknown transition-invariant " ref-id)))))))

            (if (seq @errs)
              (first @errs)
              {:verdict :accept
               :module (second root)
               :core-invariants (count (filter #(and (list? %) (= 'invariant (first %))) decls))
               :transition-invariants (count @t-invs)
               :state-machines (count @state-machines)})))))))

(defn validate-sibling-vectors [path]
  (let [fname (fs/file-name path)
        parsed (read-pure-forms (slurp path))]
    (cond
      (not (or (str/ends-with? fname "-conformance.kotoba")
               (str/ends-with? fname "_vectors.kotoba")))
      {:verdict :reject :reason :oac-ext7/invalid-vector-filename
       :detail (str "sibling vector file must match *-conformance.kotoba or *_vectors.kotoba: " fname)}

      (= :reject (:verdict parsed)) parsed

      :else
      (let [root (first (:forms parsed))]
        (if-not (and (list? root) (= 'oac-ext7-vectors (first root)))
          {:verdict :reject :reason :oac-ext7/invalid-vector-header
           :detail "expected (oac-ext7-vectors <sym> ...)"}
          (let [[hdr decls] (split-header-and-decls (drop 2 root))
                kinds (or (:vector-kinds hdr) #{})
                vecs (filter #(and (list? %) (= 'conformance-vector (first %))) decls)
                bad (first (keep (fn [v]
                                   (let [m (clause-map (drop 2 v))]
                                     (cond
                                       (and (seq kinds) (not (contains? kinds (:kind m))))
                                       {:verdict :reject :reason :oac-ext7/unknown-registry-kind :detail (str "vector " (second v) " unknown :kind")}
                                       (not (boolean? (:expect-allow m)))
                                       {:verdict :reject :reason :oac-ext7/invalid-vector :detail (str "vector " (second v) " requires boolean :expect-allow")}
                                       (not (and (string? (:expected-code m)) (not (str/blank? (:expected-code m)))))
                                       {:verdict :reject :reason :oac-ext7/invalid-vector :detail (str "vector " (second v) " requires non-empty :expected-code")}
                                       :else nil)))
                                 vecs))]
            (or bad {:verdict :accept :vectors (count vecs)})))))))

(def failures (atom []))
(defn report! [ok? label & [detail]]
  (println (if ok? "PASS" "FAIL") label (if detail (pr-str detail) ""))
  (when-not ok? (swap! failures conj label)))

(defn run-check []
  (let [schema (edn/read-string (slurp schema-path))
        typed-mts (edn/read-string (slurp typed-mts-ssot-path))
        restricted-tokens (get-in typed-mts [:profiles :restricted-mts :forbidden-tokens])
        schema-tokens (get-in schema [:restricted-mts-alignment :baseline-forbidden-tokens])
        manifest-res (read-pure-forms (slurp (str conf-dir "/manifest.kotoba")))]
    (report! (and (= :proposed (:kotoba.oac.ext7-reconciled/status schema))
                  (true? (:kotoba.oac.ext7-reconciled/proposal-only schema))
                  (false? (:kotoba.oac.ext7-reconciled/grants-authority schema))
                  (= 7 (count (:forms schema)))
                  (contains? (:forms schema) :transition-invariant)
                  (fs/regular-file? ipld-schema-path))
             "schema: lang/oac-ext7-reconciled-proposed.edn is :proposed, 7 forms, transition-invariant present, IPLD schema exists"
             {:version (:kotoba.oac.ext7-reconciled/schema-version schema)
              :forms (vec (sort (keys (:forms schema))))})

    (report! (and (seq restricted-tokens) (= restricted-tokens schema-tokens))
             "ssot: :restricted-mts :forbidden-tokens matches lang/typed-mts-osdk.edn verbatim"
             {:tokens restricted-tokens})

    (report! (= :ok (:verdict manifest-res))
             "manifest: manifest.kotoba is pure Kotoba S-form"
             {:verdict (:verdict manifest-res)})

    (when (= :ok (:verdict manifest-res))
      (let [root (first (:forms manifest-res))
            m (clause-map (drop 2 root))
            cases (mapv #(assoc (clause-map (drop 2 %)) :id (second %)) (:cases m))]
        (doseq [{:keys [id kind expected-reason file]} cases]
          (let [fpath (str conf-dir "/" file)
                res (case kind
                      :accept (validate-ontology-module fpath restricted-tokens)
                      :accept-vectors (validate-sibling-vectors fpath)
                      :reject (validate-ontology-module fpath restricted-tokens))]
            (if (#{:accept :accept-vectors} kind)
              (report! (= :accept (:verdict res)) (str "case " id " (" (name kind) ")") res)
              (report! (and (= :reject (:verdict res)) (= expected-reason (:reason res)))
                       (str "case " id " (reject " expected-reason ")") res))))
        (let [neg-reasons (map :expected-reason (filter #(= :reject (:kind %)) cases))]
          (report! (= (count neg-reasons) (count (set neg-reasons)))
                   "conformance: every negative fixture tests a distinct rejection reason"
                   {:count (count neg-reasons)}))))

    (println)
    (if (seq @failures)
      (do (println (count @failures) "FAILED") (System/exit 1))
      (println "OAC-EXT7-RECONCILED ALL PASS"))))

(let [[cmd] *command-line-args*]
  (case (or cmd "check")
    "check" (run-check)
    (do (println "Usage: bb scripts/check-oac-ext7-reconciled.bb check")
        (System/exit 2))))
