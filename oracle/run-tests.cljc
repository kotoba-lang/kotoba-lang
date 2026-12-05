;; kbb --backend sci --classpath "oracle/src:oracle/test:src:test:$(kbb -Spath -M:test)" oracle/run-tests.cljc
;;
;; Oracle runner for the Inc / RIPO / kinetic reference implementations
;; (oracle/ORACLE.edn, KOTOBA-1018). Run from the repository root: the tests
;; read the contracts in lang/*.edn by repository-relative path. It is not
;; part of run-tests.cljk, CI, a gate, a build or a runtime path.
(ns oracle.run-tests
  (:require [cljs.test :as t]
            [kotoba.lang.inc-test]
            [kotoba.lang.ripo-test]
            [kotoba.lang.ripo-kinetic-test]))

(t/run-tests 'kotoba.lang.inc-test
             'kotoba.lang.ripo-test
             'kotoba.lang.ripo-kinetic-test)
