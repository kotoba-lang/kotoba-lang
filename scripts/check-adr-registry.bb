#!/usr/bin/env bb
;; Canonical numeric ADR ID registry validator (KOTOBA-1122 / KOTOBA-238).
;;
;; Hosted Babashka tooling (JUN-974). Validates lang/adr-registry.edn against
;; com-junkawasaki/west-manifest owner-gates-policy.mts Rules 8 and 11:
;;   - Valid EDN map schema and authority/version/coverage fields
;;   - Primary key :repo-path equals <repo>:<path> (no renaming)
;;   - Every referenced :path (and optional :spec) exists as a regular file on disk
;;   - Every :number matches ^\d{3,10}$ and every :adr-id matches ^ADR-\d{3,10}$
;;   - Zero duplicate :repo-path, :adr-id, exact :number, or numeric-value :number
;;   - Immutable :previous-number if present
;;   - Valid :status in #{:proposed :accepted :superseded :deprecated :rejected}
;;   - :kotoba.lang.adr-registry/next-number matches Rule 11 nextAdrNumber
;;   - :non-adr-files are well-formed, exist, and do not overlap :entries
;;   - When :coverage is :complete, every docs/adr/ADR-*.md is bound in :entries
;;
;; Usage: bb scripts/check-adr-registry.bb [check|self-test] [root]
;; Exit 0 on pass, 1 on validation failure, 2 on usage error.
(require '[babashka.fs :as fs]
         '[clojure.edn :as edn]
         '[clojure.string :as str])

(def registry-rel-path "lang/adr-registry.edn")
(def repo-re #"^[a-zA-Z0-9._-]+/[a-zA-Z0-9._-]+$")
(def repo-path-re #"^[a-zA-Z0-9._-]+/[a-zA-Z0-9._-]+:[^\s]+$")
(def number-re #"^\d{3,10}$")
(def adr-id-re #"^ADR-\d{3,10}$")
(def linear-key-re #"^(?:AWAI|KOTOBA|JUN)-\d+$")
(def allowed-statuses #{:proposed :accepted :superseded :deprecated :rejected})
(def allowed-coverages #{:partial :complete})

(defn safe-rel-path? [p]
  (boolean (and (string? p)
                (not (str/blank? p))
                (not (str/starts-with? p "/"))
                (not (str/includes? p ".."))
                (not (re-find #"\s" p)))))

(defn non-empty-str? [x]
  (boolean (and (string? x) (not (str/blank? x)))))

(defn next-adr-number
  "Deterministic Rule 11 nextAdrNumber: max numeric ADR number + 1, zero-padded to >= 4 digits."
  [numbers]
  (let [next-n (inc (reduce max 0N (map bigint numbers)))]
    (if (< next-n 1000N)
      (format "%04d" (long next-n))
      (str next-n))))

(defn validate-entry [root authority idx entry]
  (if-not (map? entry)
    [(str "entries[" idx "]: entry must be a map")]
    (let [{:keys [repo-path repo path number adr-id previous-number
                  status title linear-keys spec renamed]} entry
          label (str "entries[" idx "](" (or repo-path path "?") ")")
          errs (atom [])
          err! (fn [msg] (swap! errs conj (str label ": " msg)))]
      (when-not (and (string? repo) (re-matches repo-re repo) (= repo authority))
        (err! (str "invalid or mismatched :repo " (pr-str repo) " (expected " (pr-str authority) ")")))
      (if-not (safe-rel-path? path)
        (err! (str "invalid relative :path " (pr-str path)))
        (when-not (fs/regular-file? (fs/file root path))
          (err! (str "referenced :path does not exist on disk: " path))))
      (when-not (and (string? repo-path)
                     (re-matches repo-path-re repo-path)
                     (string? repo)
                     (string? path)
                     (= repo-path (str repo ":" path)))
        (err! (str "invalid or mismatched :repo-path " (pr-str repo-path))))
      (when-not (and (string? number) (re-matches number-re number))
        (err! (str "invalid :number " (pr-str number) " (expected ^\\d{3,10}$)")))
      (when-not (and (string? adr-id)
                     (re-matches adr-id-re adr-id)
                     (string? number)
                     (= adr-id (str "ADR-" number)))
        (err! (str "invalid or mismatched :adr-id " (pr-str adr-id) " (expected ADR-" number ")")))
      (when (and (contains? entry :previous-number)
                 (not= previous-number number))
        (err! (str "ADR numbers never change (:previous-number " (pr-str previous-number) " != :number " (pr-str number) ")")))
      (when-not (contains? allowed-statuses status)
        (err! (str "invalid :status " (pr-str status) " (allowed: " (pr-str (vec (sort allowed-statuses))) ")")))
      (when-not (non-empty-str? title)
        (err! "missing or blank :title"))
      (when (contains? entry :linear-keys)
        (when-not (and (vector? linear-keys)
                       (seq linear-keys)
                       (every? #(and (string? %) (re-matches linear-key-re %)) linear-keys))
          (err! (str "invalid :linear-keys " (pr-str linear-keys) " (expected non-empty vector of AWAI|KOTOBA|JUN-<n>)"))))
      (when (contains? entry :spec)
        (if-not (safe-rel-path? spec)
          (err! (str "invalid relative :spec " (pr-str spec)))
          (when-not (fs/regular-file? (fs/file root spec))
            (err! (str "referenced :spec does not exist on disk: " spec)))))
      (when (and (contains? entry :renamed) (not (false? renamed)))
        (err! (str ":renamed must be false (Rule 11 forbids renaming ADR files), got " (pr-str renamed))))
      @errs)))

(defn validate-non-adr-files [root authority entry-keys non-adr-files]
  (if-not (vector? non-adr-files)
    [":non-adr-files must be a vector"]
    (let [errs (atom [])
          seen (atom #{})]
      (doseq [[idx item] (map-indexed vector non-adr-files)]
        (let [label (str "non-adr-files[" idx "]")]
          (if-not (map? item)
            (swap! errs conj (str label ": item must be a map"))
            (let [{:keys [repo-path path reason]} item]
              (if-not (safe-rel-path? path)
                (swap! errs conj (str label ": invalid relative :path " (pr-str path)))
                (when-not (fs/regular-file? (fs/file root path))
                  (swap! errs conj (str label ": :path does not exist on disk: " path))))
              (when-not (and (string? repo-path)
                             (re-matches repo-path-re repo-path)
                             (string? authority)
                             (string? path)
                             (= repo-path (str authority ":" path)))
                (swap! errs conj (str label ": invalid or mismatched :repo-path " (pr-str repo-path))))
              (when-not (non-empty-str? reason)
                (swap! errs conj (str label ": missing or blank :reason")))
              (when (contains? @seen repo-path)
                (swap! errs conj (str label ": duplicate :non-adr-files :repo-path " repo-path)))
              (when (contains? entry-keys repo-path)
                (swap! errs conj (str label ": overlaps :entries :repo-path " repo-path)))
              (swap! seen conj repo-path)))))
      @errs)))

(defn duplicate-errors [label vals]
  (for [[v cnt] (frequencies (remove nil? vals))
        :when (> cnt 1)]
    (str "duplicate " label ": " (pr-str v) " (count " cnt ")")))

(defn findings
  "{:checked n :errors [...]} for lang/adr-registry.edn under ROOT."
  [root]
  (let [reg-file (fs/file root registry-rel-path)]
    (if-not (fs/regular-file? reg-file)
      {:checked 0 :errors [(str "missing registry file: " registry-rel-path)]}
      (let [parsed (try
                     {:ok true :data (edn/read-string (slurp reg-file))}
                     (catch Exception e
                       {:ok false :error (.getMessage e)}))]
        (if-not (:ok parsed)
          {:checked 0 :errors [(str "invalid EDN in " registry-rel-path ": " (:error parsed))]}
          (let [reg (:data parsed)]
            (if-not (map? reg)
              {:checked 0 :errors [(str registry-rel-path " top-level value must be a map")]}
              (let [version (:kotoba.lang.adr-registry/version reg)
                    authority (:kotoba.lang.adr-registry/authority reg)
                    coverage (:kotoba.lang.adr-registry/coverage reg)
                    next-num (:kotoba.lang.adr-registry/next-number reg)
                    entries (:entries reg)
                    errs (atom [])
                    err! (fn [msg] (swap! errs conj msg))]
                (when-not (= 1 version)
                  (err! (str "expected :kotoba.lang.adr-registry/version 1, got " (pr-str version))))
                (when-not (and (string? authority) (re-matches repo-re authority))
                  (err! (str "invalid :kotoba.lang.adr-registry/authority " (pr-str authority))))
                (when-not (contains? allowed-coverages coverage)
                  (err! (str "invalid :kotoba.lang.adr-registry/coverage " (pr-str coverage))))
                (when-not (and (string? next-num) (re-matches number-re next-num))
                  (err! (str "invalid :kotoba.lang.adr-registry/next-number " (pr-str next-num))))
                (if-not (and (vector? entries) (seq entries))
                  (do
                    (err! ":entries must be a non-empty vector")
                    {:checked 0 :errors @errs})
                  (let [_ (doseq [[idx e] (map-indexed vector entries)
                                  msg (validate-entry root authority idx e)]
                            (err! msg))
                        map-entries (filter map? entries)
                        entry-keys (map :repo-path map-entries)
                        entry-key-set (set (remove nil? entry-keys))
                        adr-ids (map :adr-id map-entries)
                        numbers (map :number map-entries)
                        valid-numbers (filter #(and (string? %) (re-matches number-re %)) numbers)
                        numeric-vals (map bigint valid-numbers)]
                    (doseq [msg (concat (duplicate-errors ":repo-path" entry-keys)
                                        (duplicate-errors ":adr-id" adr-ids)
                                        (duplicate-errors ":number" numbers)
                                        (duplicate-errors "numeric :number value" numeric-vals))]
                      (err! msg))
                    (when (seq valid-numbers)
                      (let [expected-next (next-adr-number valid-numbers)]
                        (when (and (string? next-num) (re-matches number-re next-num) (not= next-num expected-next))
                          (err! (str ":kotoba.lang.adr-registry/next-number mismatch: expected "
                                     (pr-str expected-next) ", got " (pr-str next-num))))))
                    (when (contains? reg :non-adr-files)
                      (doseq [msg (validate-non-adr-files root authority entry-key-set (:non-adr-files reg))]
                        (err! msg)))
                    (when (= :complete coverage)
                      (let [adr-dir (fs/file root "docs/adr")]
                        (when (fs/directory? adr-dir)
                          (doseq [f (sort (map str (fs/list-dir adr-dir "ADR-*.md")))]
                            (let [rel (str "docs/adr/" (fs/file-name f))
                                  rk (str authority ":" rel)]
                              (when-not (contains? entry-key-set rk)
                                (err! (str "coverage :complete missing ADR file: " rk))))))))
                    {:checked (count entries) :errors @errs}))))))))))

(defn check [root]
  (let [{:keys [checked errors]} (findings root)]
    (doseq [e errors]
      (println (str "ERROR\t" e)))
    (println (str "CHECKED\t" checked "\tERRORS\t" (count errors)))
    (if (seq errors) 1 0)))

(defn self-test []
  (let [base-reg (fn [entries & {:as extra}]
                   (merge {:kotoba.lang.adr-registry/version 1
                           :kotoba.lang.adr-registry/authority "kotoba-lang/kotoba-lang"
                           :kotoba.lang.adr-registry/coverage :partial
                           :kotoba.lang.adr-registry/next-number "0002"
                           :entries entries}
                          extra))
        entry-a {:repo-path "kotoba-lang/kotoba-lang:docs/adr/ADR-a.md"
                 :repo "kotoba-lang/kotoba-lang"
                 :path "docs/adr/ADR-a.md"
                 :number "0001"
                 :adr-id "ADR-0001"
                 :status :proposed
                 :title "ADR A"
                 :linear-keys ["KOTOBA-1122"]
                 :spec "lang/a.edn"
                 :renamed false}
        entry-b {:repo-path "kotoba-lang/kotoba-lang:docs/adr/ADR-b.md"
                 :repo "kotoba-lang/kotoba-lang"
                 :path "docs/adr/ADR-b.md"
                 :number "0002"
                 :adr-id "ADR-0002"
                 :status :accepted
                 :title "ADR B"}
        cases [["valid-partial"
                0
                (base-reg [entry-a]
                          :non-adr-files [{:repo-path "kotoba-lang/kotoba-lang:docs/adr/note.md"
                                           :path "docs/adr/note.md"
                                           :reason "non-ADR note"}])]
               ["dup-adr-id" 1 (base-reg [entry-a (assoc entry-b :number "0001" :adr-id "ADR-0001")])]
               ["dup-numeric-alias" 1 (base-reg [entry-a (assoc entry-b :number "001" :adr-id "ADR-001")])]
               ["dup-repo-path" 1 (base-reg [entry-a (assoc entry-a :number "0002" :adr-id "ADR-0002")] :kotoba.lang.adr-registry/next-number "0003")]
               ["invalid-slug-adr-id" 1 (base-reg [(assoc entry-a :adr-id "ADR-a")])]
               ["short-adr-id" 1 (base-reg [(assoc entry-a :number "01" :adr-id "ADR-01")])]
               ["long-adr-id" 1 (base-reg [(assoc entry-a :number "12345678901" :adr-id "ADR-12345678901")])]
               ["missing-file" 1 (base-reg [(assoc entry-a :repo-path "kotoba-lang/kotoba-lang:docs/adr/ADR-missing.md" :path "docs/adr/ADR-missing.md")])]
               ["invalid-status" 1 (base-reg [(assoc entry-a :status :draft)])]
               ["renumbered-previous" 1 (base-reg [(assoc entry-a :previous-number "0009")])]
               ["wrong-next-number" 1 (base-reg [entry-a] :kotoba.lang.adr-registry/next-number "0005")]
               ["mismatched-repo-path" 1 (base-reg [(assoc entry-a :repo-path "kotoba-lang/kotoba-lang:docs/adr/ADR-b.md")])]
               ["invalid-linear-key" 1 (base-reg [(assoc entry-a :linear-keys ["ENG-1"])])]
               ["non-adr-overlap" 1 (base-reg [entry-a]
                                              :non-adr-files [{:repo-path (:repo-path entry-a)
                                                               :path (:path entry-a)
                                                               :reason "overlap"}])]
               ["complete-missing-adr" 1 (base-reg [entry-a] :kotoba.lang.adr-registry/coverage :complete)]]
        results (for [[cname expected reg] cases]
                  (let [dir (fs/create-temp-dir)
                        put (fn [p s] (fs/create-dirs (fs/parent (fs/file dir p))) (spit (fs/file dir p) s))]
                    (try
                      (put "docs/adr/ADR-a.md" "# ADR A\n")
                      (put "docs/adr/ADR-b.md" "# ADR B\n")
                      (put "docs/adr/note.md" "# Note\n")
                      (put "lang/a.edn" "{}\n")
                      (put registry-rel-path (pr-str reg))
                      (let [{:keys [errors]} (findings dir)
                            actual (if (seq errors) 1 0)
                            ok? (= expected actual)]
                        (when-not ok?
                          (println (str "SELF-TEST-FAIL\t" cname "\texpected=" expected "\tactual=" actual "\terrors=" (pr-str errors))))
                        ok?)
                      (finally (fs/delete-tree dir)))))
        passed (count (filter true? results))
        total (count cases)]
    (println (str "SELF-TEST " (if (= passed total) "PASS " "FAIL ") passed "/" total))
    (if (= passed total) 0 1)))

(let [[mode root] *command-line-args*]
  (System/exit (case (or mode "check")
                 "check" (check (or root "."))
                 "self-test" (self-test)
                 2)))
