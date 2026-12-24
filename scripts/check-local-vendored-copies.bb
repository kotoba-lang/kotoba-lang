#!/usr/bin/env bb
;; This repository's OWN copies of the files it is the authority for.
;;
;; `resources/kotoba/lang/*.edn` is what consumers read from the classpath;
;; `lang/*.edn` is the authority. #849 (2026-11-05) moved two authorities and
;; left both copies behind, and nothing on a pull request compared them: the
;; suite that does (grammar_authority_test) runs on the JVM and in no job.
;;
;; Local files only, no network. Other repositories' copies are the question of
;; scripts/check-vendored-copies-fleet.cljk.
;;
;; usage: bb scripts/check-local-vendored-copies.bb [check|self-test] [root]
;; exit 0 in sync, 1 a copy differs or is missing, 2 nothing could be compared
(require '[babashka.fs :as fs]
         '[clojure.edn :as edn])

(defn findings
  "{:compared n :bad [[copy reason] ...]} for the registry under ROOT."
  [root]
  (let [{:keys [copies] self :kotoba.lang.vendored-copies/authority}
        (edn/read-string (slurp (fs/file root "lang/vendored-copies.edn")))
        own (filter #(= self (:repo %)) copies)]
    {:compared (count own)
     :bad (vec (for [{:keys [authority path]} own
                     :let [a (fs/file root authority)
                           c (fs/file root path)
                           reason (cond
                                    (not (fs/exists? a)) (str "authority " authority " is missing")
                                    (not (fs/exists? c)) "is missing"
                                    (not= (slurp a) (slurp c)) (str "differs from " authority))]
                     :when reason]
                 [path reason]))}))

(defn check [root]
  (let [{:keys [compared bad]} (findings root)]
    (doseq [[path reason] bad]
      (println (str "DRIFT\t" path "\t" reason "; copy the authority over it")))
    (println (str "COMPARED\t" compared "\tDRIFT\t" (count bad)))
    (cond (zero? compared) 2 (seq bad) 1 :else 0)))

(defn self-test
  "The check has to refuse a changed copy, a missing copy and an empty registry."
  []
  (let [dir (fs/create-temp-dir)
        put (fn [p s] (fs/create-dirs (fs/parent (fs/file dir p))) (spit (fs/file dir p) s))
        registry (fn [copies] (pr-str {:kotoba.lang.vendored-copies/authority "o/r" :copies copies}))
        one {:authority "lang/x.edn" :repo "o/r" :path "resources/x.edn"}
        other {:authority "lang/x.edn" :repo "o/else" :path "nowhere.edn"}]
    (try
      (put "lang/x.edn" "{:a 1}")
      (put "resources/x.edn" "{:a 1}")
      (put "lang/vendored-copies.edn" (registry [one other]))
      (let [same (check dir)
            _ (put "resources/x.edn" "{:a 2}")
            changed (check dir)
            _ (fs/delete (fs/file dir "resources/x.edn"))
            missing (check dir)
            _ (put "lang/vendored-copies.edn" (registry [other]))
            empty-registry (check dir)
            got [same changed missing empty-registry]]
        (println (str "SELF-TEST\t" got))
        (if (= [0 1 1 2] got) 0 1))
      (finally (fs/delete-tree dir)))))

(let [[mode root] *command-line-args*]
  (System/exit (case (or mode "check")
                 "check" (check (or root "."))
                 "self-test" (self-test)
                 2)))
