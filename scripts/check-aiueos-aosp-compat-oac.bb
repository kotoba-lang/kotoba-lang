#!/usr/bin/env bb
;; AIUEOS x Android AOSP / LineageOS 24.0 Compatibility Ontology-as-Code (OaC)
;; Conformance Checker & Deterministic Gap / TOC / Dijkstra Calculator
;; (KOTOBA-1045 / KOTOBA-1046).
;;
;; Hosted tooling (Babashka), NOT a native gate (see native/src/kotoba/lang/aiueos_aosp_gap.kotoba
;; for the Amu-selfhost compiled native calculator and validator).
;;
;; Usage (from repository root):
;;   bb scripts/check-aiueos-aosp-compat-oac.bb check
;;   bb scripts/check-aiueos-aosp-compat-oac.bb compute

(ns check-aiueos-aosp-compat-oac
  (:require [cheshire.core :as json]
            [clojure.edn :as edn]
            [clojure.java.io :as io]
            [clojure.set :as set]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]))

(def conf-dir "lang/aiueos-aosp-compat-conformance")
(def compat-ontology-path "lang/aiueos-aosp-compat-ontology.kotoba")
(def native-gap-path "native/src/kotoba/lang/aiueos_aosp_gap.kotoba")
(defn conf-path [& xs] (str/join "/" (cons conf-dir xs)))

;; ============================================================================
;; 1. Base32 / CIDv1 / Strict DAG-CBOR (exact parity with check-ontology-as-code-conformance.bb)
;; ============================================================================

(def b32 "abcdefghijklmnopqrstuvwxyz234567")

(defn base32 [^bytes bs]
  (loop [acc 0 bits 0 [b & more :as all] (seq bs) out (StringBuilder.)]
    (cond
      (>= bits 5) (let [bits' (- bits 5)]
                    (.append out (.charAt b32 (bit-and (bit-shift-right acc bits') 31)))
                    (recur (bit-and acc (dec (bit-shift-left 1 bits'))) bits' all out))
      (seq all) (recur (bit-or (bit-shift-left acc 8) (bit-and b 0xff)) (+ bits 8) more out)
      (pos? bits) (str (.append out (.charAt b32 (bit-and (bit-shift-left acc (- 5 bits)) 31))))
      :else (str out))))

(defn unbase32 [^String s]
  (let [out (ByteArrayOutputStream.)]
    (loop [acc 0 bits 0 [c & more :as all] (seq s)]
      (cond
        (>= bits 8) (let [bits' (- bits 8)]
                      (.write out (int (bit-and (bit-shift-right acc bits') 0xff)))
                      (recur (bit-and acc (dec (bit-shift-left 1 bits'))) bits' all))
        (seq all) (let [v (str/index-of b32 c)]
                    (when-not v (throw (ex-info "bad base32" {:reason :cid/bad-base32 :s s})))
                    (recur (bit-or (bit-shift-left acc 5) v) (+ bits 5) more))
        :else (.toByteArray out)))))

(defn sha256 [^bytes bs] (.digest (MessageDigest/getInstance "SHA-256") bs))
(def dag-cbor-cid-prefix (byte-array [0x01 0x71 0x12 0x20]))

(defn cid-of [^bytes block]
  (str "b" (base32 (byte-array (concat dag-cbor-cid-prefix (sha256 block))))))

(defn valid-cidv1-base32? [s]
  (boolean (and (string? s)
                (>= (count s) 50)
                (re-matches #"b[a-z2-7]+" s))))

(defn cid->bytes [^String cid]
  (when-not (valid-cidv1-base32? cid)
    (throw (ex-info "invalid CIDv1 base32" {:reason :cid/invalid :cid cid})))
  (unbase32 (subs cid 1)))

(defn- head [^ByteArrayOutputStream out major n]
  (let [m (bit-shift-left major 5)]
    (cond
      (< n 24) (.write out (int (+ m n)))
      (< n 0x100) (do (.write out (int (+ m 24))) (.write out (int n)))
      (< n 0x10000) (do (.write out (int (+ m 25)))
                        (doseq [s [8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff)))))
      (< n 0x100000000) (do (.write out (int (+ m 26)))
                            (doseq [s [24 16 8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff)))))
      :else (do (.write out (int (+ m 27)))
                (doseq [s [56 48 40 32 24 16 8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff))))))))

(defn- utf8 ^bytes [^String s] (.getBytes s "UTF-8"))

(defn- key-order [a b]
  (let [ba (utf8 a) bb (utf8 b)]
    (if (not= (alength ba) (alength bb))
      (compare (alength ba) (alength bb))
      (compare (vec (map #(bit-and % 0xff) ba)) (vec (map #(bit-and % 0xff) bb))))))

(defn- link-node? [v] (and (map? v) (= 1 (count v)) (string? (get v "/"))))

(defn- enc [^ByteArrayOutputStream out v]
  (cond
    (nil? v) (.write out 0xf6)
    (true? v) (.write out 0xf5)
    (false? v) (.write out 0xf4)
    (integer? v) (if (neg? v) (head out 1 (- -1 v)) (head out 0 v))
    (bytes? v) (do (head out 2 (alength ^bytes v)) (.write out ^bytes v 0 (alength ^bytes v)))
    (string? v) (let [b (utf8 v)] (head out 3 (alength b)) (.write out b 0 (alength b)))
    (link-node? v) (let [cb (cid->bytes (get v "/"))]
                     (.write out 0xd8) (.write out 42)
                     (head out 2 (inc (alength cb))) (.write out 0) (.write out cb 0 (alength cb)))
    (map? v) (let [ks (keys v)]
               (when-not (every? string? ks)
                 (throw (ex-info "DAG-CBOR map keys must be strings" {:keys ks})))
               (head out 5 (count v))
               (doseq [k (sort key-order ks)] (enc out k) (enc out (get v k))))
    (sequential? v) (do (head out 4 (count v)) (doseq [x v] (enc out x)))
    :else (throw (ex-info "unsupported IPLD value" {:value v :type (type v)}))))

(defn encode-dag-cbor ^bytes [v]
  (let [o (ByteArrayOutputStream.)] (enc o v) (.toByteArray o)))

(defn- unsigned-bytes-cmp [^bytes a ^bytes b]
  (let [na (alength a) nb (alength b) m (min na nb)]
    (loop [i 0]
      (if (= i m)
        (compare na nb)
        (let [va (bit-and (aget a i) 0xff) vb (bit-and (aget b i) 0xff)]
          (if (not= va vb) (compare va vb) (recur (inc i))))))))

(defn form->ipld [x]
  (cond
    (nil? x) nil
    (boolean? x) x
    (integer? x) x
    (string? x) x
    (float? x) (let [bits (Double/doubleToRawLongBits (double x))
                     bs (byte-array (for [s [56 48 40 32 24 16 8 0]]
                                      (unchecked-byte (bit-and (unsigned-bit-shift-right bits s) 0xff))))]
                 {"f64" bs})
    (symbol? x) {"sym" (if (namespace x) (str (namespace x) "/" (name x)) (name x))}
    (keyword? x) {"kw" (if (namespace x) (str (namespace x) "/" (name x)) (name x))}
    (list? x) (if (and (= 2 (count x)) (= 'ref (first x)) (string? (second x)) (valid-cidv1-base32? (second x)))
                {"/" (second x)}
                (mapv form->ipld x))
    (vector? x) {"vec" (mapv form->ipld x)}
    (set? x) (let [items (map (fn [el] (let [ir (form->ipld el)] [(encode-dag-cbor ir) ir])) x)]
               {"set" (mapv second (sort (fn [[ba _] [bb _]] (unsigned-bytes-cmp ba bb)) items))})
    (map? x) (let [entries (map (fn [[k v]]
                                  (let [kr (form->ipld k) vr (form->ipld v)]
                                    [(encode-dag-cbor kr) [kr vr]]))
                                x)]
               {"map" (mapv second (sort (fn [[ba _] [bb _]] (unsigned-bytes-cmp ba bb)) entries))})
    :else (throw (ex-info "form outside pure-form.ipldsch" {:reason :oac/non-pure-form-syntax :value x}))))

;; ============================================================================
;; 2. L0 Pure Kotoba S-form Lexical Purity Scanner
;; ============================================================================

(def refused-single-chars #{\' \` \~ \@ \^ \\})

(defn scan-pure-form-syntax [^String src]
  (let [n (count src)]
    (loop [i 0 in-str false esc false in-comment false]
      (if (>= i n)
        (if in-str {:error :oac/non-pure-form-syntax :detail "unterminated string"} nil)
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
            {:error :oac/non-pure-form-syntax :detail (str "refused token '" c "' at offset " i)}
            (= c \#)
            (let [nxt (when (< (inc i) n) (.charAt src (inc i)))]
              (if (= nxt \{)
                (recur (+ i 2) false false false)
                {:error :oac/non-pure-form-syntax
                 :detail (str "refused dispatch '#" (or nxt "<eof>") "' at offset " i)}))
            :else (recur (inc i) false false false)))))))

(defn read-pure-forms [^String src]
  (if-let [err (scan-pure-form-syntax src)]
    {:verdict :reject :reason (:error err) :detail (:detail err)}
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
                        :detail "bare top-level nil is refused by lang/pure-form.ipldsch"}
              :else (recur (conj forms f))))))
      (catch Exception e
        {:verdict :reject
         :reason (or (:reason (ex-data e)) :oac/non-pure-form-syntax)
         :detail (.getMessage e)}))))

;; ============================================================================
;; 3. L1 Core OaC + AIUEOS x AOSP Compatibility Domain Invariant Checker
;; ============================================================================

(def allowed-decl-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection})

(def allowed-vm-profiles
  #{:awai-vm-android-cuttlefish-kvm-gad :physical-device-hardware})

(def allowed-gap-kinds
  #{:closed :missing :c-bound :x86-only :qemu-only :abi-divergent :compiler-blocked})

(def unverified-qual-states
  #{:proposed :direction :blocked})

(defn clause-map [clauses]
  (reduce (fn [acc item]
            (if (and (list? item) (= 2 (count item)) (keyword? (first item)))
              (assoc acc (first item) (second item))
              acc))
          {} clauses))

(defn split-header-and-decls [body]
  (let [header (take-while #(and (list? %) (keyword? (first %))) body)
        decls (drop-while #(and (list? %) (keyword? (first %))) body)]
    [(clause-map header) (vec decls)]))

(defn cid-form? [x]
  (and (list? x) (= 3 (count x)) (= 'cid (first x)) (keyword? (second x)) (string? (nth x 2))))

(defn check-typed-cid [expected-kind val context]
  (cond
    (not (cid-form? val))
    {:verdict :reject :reason :oac/cid-kind-conflation
     :detail (str context ": expected (cid " expected-kind " \"b...\"), got " (pr-str val))}
    (not= expected-kind (second val))
    {:verdict :reject :reason :oac/cid-kind-conflation
     :detail (str context ": expected CID kind " expected-kind ", got " (second val))}
    (not (valid-cidv1-base32? (nth val 2)))
    {:verdict :reject :reason :oac/cid-kind-conflation
     :detail (str context ": invalid CIDv1 base32 " (nth val 2))}
    :else nil))

(defn check-evidence-locator [loc context]
  (if-not (and (list? loc) (= 'evidence-locator (first loc)))
    {:verdict :reject :reason :oac/invalid-evidence-locator
     :detail (str context ": expected (evidence-locator ...)")}
    (let [m (clause-map (rest loc))
          cid-val (:cid m)
          p (:path m)]
      (cond
        (nil? cid-val)
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": missing :cid")}
        (not (cid-form? cid-val))
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": :cid must be typed (cid :cid/evidence ...)")}
        (not= :cid/evidence (second cid-val))
        {:verdict :reject :reason :oac/cid-kind-conflation :detail (str context ": evidence-locator requires :cid/evidence")}
        (not (valid-cidv1-base32? (nth cid-val 2)))
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": invalid CIDv1")}
        (not (vector? p))
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": missing or non-vector :path")}
        (not-every? #(or (string? %) (and (integer? %) (not (neg? %)))) p)
        {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str context ": :path segments must be strings or non-negative integers")}
        :else nil))))

(defn collect-declarations [decls]
  (reduce
   (fn [env d]
     (if-not (and (list? d) (symbol? (first d)))
       env
       (let [h (first d) id (second d) m (clause-map (drop 2 d))]
         (case h
           datatype (update env :datatypes assoc id m)
           interface (update env :interfaces assoc id m)
           class (update env :classes assoc id m)
           property (update env :properties assoc id m)
           relation (update env :relations assoc id m)
           qualification-state (update env :qualifications assoc id m)
           forbidden-claim (update env :forbidden-claims assoc id m)
           claim (update env :claims assoc id m)
           action (update env :actions assoc id m)
           ruleset (update env :rulesets assoc id m)
           projection (update env :projections assoc id m)
           instance (let [cls (second d) inst-id (nth d 2) im (clause-map (drop 3 d))]
                      (update-in env [:instances cls] (fnil assoc {}) inst-id im))
           env))))
   {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
    :qualifications {} :forbidden-claims {} :claims {} :actions {}
    :rulesets {} :projections {} :instances {}}
   decls))

(defn merge-env [a b]
  (merge-with (fn [x y]
                (if (and (map? x) (map? y) (every? map? (vals x)) (every? map? (vals y)))
                  (merge-with merge x y)
                  (merge x y)))
              a b))

(declare load-and-validate-module)

(defn load-imports [imports seen]
  (reduce
   (fn [acc imp-path]
     (if (:verdict acc)
       acc
       (if (contains? seen imp-path)
         acc
         (let [res (load-and-validate-module imp-path (conj seen imp-path))]
           (if (= :reject (:verdict res))
             res
             (update acc :env merge-env (:env res)))))))
   {:env {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
          :qualifications {} :forbidden-claims {} :claims {} :actions {}
          :rulesets {} :projections {} :instances {}}}
   imports))

(defn type-known? [env t]
  (or (contains? (:datatypes env) t)
      (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn class-or-iface? [env t]
  (or (contains? (:classes env) t)
      (contains? (:interfaces env) t)))

(defn forbidden-pattern-hit [env text]
  (when (string? text)
    (let [low (str/lower-case text)]
      (some (fn [[fid fm]]
              (when (some #(str/includes? low (str/lower-case %)) (:patterns fm))
                fid))
            (:forbidden-claims env)))))

(defn check-vm-profile [profile context]
  (when-not (contains? allowed-vm-profiles profile)
    {:verdict :reject :reason :aiueos/retired-linux-vm-premise
     :detail (str context ": illegal :oracle-vm-profile " profile " (Android OS VM only, ADR-0011)")}))

(defn validate-instance [env cls inst-id im]
  (cond
    (not (contains? (:classes env) cls))
    {:verdict :reject :reason :oac/dangling-reference
     :detail (str "instance " inst-id " unknown class " cls)}

    (= cls :aiueos/OtehonBaseline)
    (or (check-typed-cid :cid/otehon-manifest (:manifest-cid im) (str "OtehonBaseline " inst-id " :manifest-cid"))
        (check-vm-profile (:oracle-vm-profile im) (str "OtehonBaseline " inst-id))
        (when-not (false? (:runtime-fallback-allowed im))
          {:verdict :reject :reason :aiueos/otehon-runtime-fallback
           :detail (str "OtehonBaseline " inst-id " MUST declare (:runtime-fallback-allowed false)")}))

    (= cls :aiueos/ReferenceMachine)
    (let [isa (:target-isa im)
          sector (:storage-sector-format im)
          parts (:gpt-partition-count im)
          p5 (:physical-p5-verified im)
          owner-gate (:requires-owner-physical-gate im)
          receipts (vals (get-in env [:instances :aiueos/CompatOracleReceipt]))
          has-physical-receipt? (some #(contains? #{:physical-device :signed-release} (:evidence-level %)) receipts)]
      (cond
        (not (contains? #{:x86_64 :aarch64} isa))
        {:verdict :reject :reason :oac/dangling-reference
         :detail (str "ReferenceMachine " inst-id " invalid :target-isa " isa)}

        (not (contains? #{:512e :4kn} sector))
        {:verdict :reject :reason :oac/dangling-reference
         :detail (str "ReferenceMachine " inst-id " invalid :storage-sector-format " sector)}

        (not (and (integer? parts) (pos? parts)))
        {:verdict :reject :reason :aiueos/weight-sum-mismatch
         :detail (str "ReferenceMachine " inst-id " requires positive integer :gpt-partition-count")}

        (not (true? owner-gate))
        {:verdict :reject :reason :aiueos/unverified-physical-reference-claim
         :detail (str "ReferenceMachine " inst-id " MUST declare (:requires-owner-physical-gate true)")}

        (and (true? p5) (not has-physical-receipt?))
        {:verdict :reject :reason :aiueos/unverified-physical-reference-claim
         :detail (str "ReferenceMachine " inst-id " claims (:physical-p5-verified true) without an admitted :physical-device/:signed-release receipt (KOTOBA-296)")}

        :else nil))

    (= cls :aiueos/RoadmapPhase)
    (check-vm-profile (:oracle-vm-profile im) (str "RoadmapPhase " inst-id))

    (= cls :aiueos/CompatOracleReceipt)
    (or (check-typed-cid :cid/compat-oracle-receipt (:oracle-receipt-cid im) (str "CompatOracleReceipt " inst-id " :oracle-receipt-cid"))
        (check-typed-cid :cid/selfhost-artifact (:selfhost-artifact-cid im) (str "CompatOracleReceipt " inst-id " :selfhost-artifact-cid"))
        (check-vm-profile (:oracle-vm-profile im) (str "CompatOracleReceipt " inst-id))
        (when (= :qemu-ovmf (:evidence-level im))
          {:verdict :reject :reason :aiueos/qemu-conflated-with-cts
           :detail (str "CompatOracleReceipt " inst-id " with :evidence-level :qemu-ovmf cannot qualify strict compatibility")}))

    (= cls :aiueos/CompatSurface)
    (let [w (:surface-weight-bp im)
          strict (:strict-compat-bp im)
          qemu (:foundation-qemu-bp im)
          gap (:gap-kind im)
          c-free (:selfhost-c-free im)
          qual (:qualification-state im)
          eff (:effort-cost im)]
      (cond
        (not (and (integer? w) (pos? w)
                  (integer? strict) (<= 0 strict w)
                  (integer? qemu) (<= 0 qemu w)))
        {:verdict :reject :reason :aiueos/weight-sum-mismatch
         :detail (str "CompatSurface " inst-id " invalid weight/score bounds")}

        (not (contains? allowed-gap-kinds gap))
        {:verdict :reject :reason :oac/dangling-reference
         :detail (str "CompatSurface " inst-id " unknown :gap-kind " gap)}

        (not (contains? (:qualifications env) qual))
        {:verdict :reject :reason :oac/dangling-reference
         :detail (str "CompatSurface " inst-id " unknown :qualification-state " qual)}

        (not (and (integer? eff) (pos? eff)))
        {:verdict :reject :reason :aiueos/weight-sum-mismatch
         :detail (str "CompatSurface " inst-id " requires positive integer :effort-cost")}

        ;; KOTOBA-296: QEMU-only progress must never be counted as strict CTS/device pass
        (and (= gap :qemu-only) (or (= strict w) (and (pos? strict) (>= strict qemu))))
        {:verdict :reject :reason :aiueos/qemu-conflated-with-cts
         :detail (str "CompatSurface " inst-id " (:gap-kind :qemu-only) inflates :strict-compat-bp=" strict)}

        ;; C-TCB surface cannot claim selfhost closure or full strict selfhost parity
        (or (and (false? c-free) (or (= gap :closed) (= strict w)))
            (and (= gap :c-bound) (or (true? c-free) (= strict w))))
        {:verdict :reject :reason :aiueos/c-tcb-in-selfhost-claim
         :detail (str "CompatSurface " inst-id " mixes C-TCB with selfhost-complete claim")}

        ;; Unverified = unachieved
        (and (contains? unverified-qual-states qual) (= strict w))
        {:verdict :reject :reason :aiueos/unverified-counted-as-pass
         :detail (str "CompatSurface " inst-id " with qualification " qual " cannot claim full strict-compat-bp")}

        :else nil))

    :else nil))

(defn validate-decl [env d]
  (cond
    (not (and (list? d) (symbol? (first d))))
    {:verdict :reject :reason :oac/unknown-declaration-head
     :detail (str "expected declaration list with symbol head, got " (pr-str d))}

    (not (contains? allowed-decl-heads (first d)))
    {:verdict :reject :reason :oac/unknown-declaration-head
     :detail (str "unrecognized declaration head: " (first d))}

    :else
    (let [h (first d) id (second d) m (clause-map (drop 2 d))]
      (case h
        class
        (let [bad-ext (first (remove #(contains? (:classes env) %) (:extends m)))
              bad-imp (first (remove #(contains? (:interfaces env) %) (:implements m)))
              id-kind (:identity-kind m)]
          (cond
            bad-ext {:verdict :reject :reason :oac/dangling-reference :detail (str "class " id " extends unknown class " bad-ext)}
            bad-imp {:verdict :reject :reason :oac/dangling-reference :detail (str "class " id " implements unknown interface " bad-imp)}
            (not (type-known? env id-kind)) {:verdict :reject :reason :oac/dangling-reference :detail (str "class " id " unknown identity-kind " id-kind)}
            :else nil))

        property
        (cond
          (not (class-or-iface? env (:domain m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "property " id " unknown domain " (:domain m))}
          (not (type-known? env (:range m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "property " id " unknown range " (:range m))}
          :else nil)

        relation
        (cond
          (not (class-or-iface? env (:domain m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "relation " id " unknown domain " (:domain m))}
          (not (class-or-iface? env (:range m)))
          {:verdict :reject :reason :oac/dangling-reference :detail (str "relation " id " unknown range " (:range m))}
          :else nil)

        claim
        (let [q (:qualification m)
              tcb (:tcb m)
              risk (:residual-risk m)
              stmt (:statement m)
              head-text (:headline m)
              ev (concat (:evidence m) (:negative-evidence m))
              bad-ev (first (keep #(check-evidence-locator % (str "claim " id)) ev))
              hit (or (forbidden-pattern-hit env stmt) (forbidden-pattern-hit env head-text))]
          (cond
            (not (contains? (:qualifications env) q))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "claim " id " unknown qualification " q)}
            hit
            {:verdict :reject :reason :oac/forbidden-absolute-claim :detail (str "claim " id " matches forbidden claim " hit)}
            (not (and (vector? tcb) (seq tcb) (every? string? tcb)))
            {:verdict :reject :reason :oac/claim-missing-tcb :detail (str "claim " id " requires non-empty :tcb string vector")}
            (not (and (vector? risk) (seq risk) (every? string? risk)))
            {:verdict :reject :reason :oac/claim-missing-residual-risk :detail (str "claim " id " requires non-empty :residual-risk string vector")}
            bad-ev bad-ev
            (and (= :safety-claim (:kind m)) (empty? (:negative-evidence m)))
            {:verdict :reject :reason :oac/invalid-evidence-locator :detail (str "safety claim " id " requires :negative-evidence")}
            :else nil))

        instance
        (validate-instance env (second d) (nth d 2) (clause-map (drop 3 d)))

        action
        (let [eff (:effect-row m)
              caps (:capabilities m)
              modes (:modes m)
              auth (:authority-source m)
              receipt (:receipt-required m)
              defcid (:implementation-defcid m)
              effectful? (and (set? eff) (seq eff))
              bad-read (first (remove #(class-or-iface? env %) (:reads m)))
              bad-write (first (remove #(class-or-iface? env %) (:writes m)))
              bad-param (first (remove (fn [[_ t]] (type-known? env t)) (:params m)))]
          (cond
            (not (contains? #{:host-grant-intersection :pure-no-authority} auth))
            {:verdict :reject :reason :oac/authority-mint-from-cid
             :detail (str "action " id " illegal :authority-source " auth)}

            (and effectful? (not= auth :host-grant-intersection))
            {:verdict :reject :reason :oac/authority-mint-from-cid
             :detail (str "effectful action " id " requires :authority-source :host-grant-intersection")}

            (and effectful? (not (true? receipt)))
            {:verdict :reject :reason :oac/authority-mint-from-cid
             :detail (str "effectful action " id " requires :receipt-required true")}

            (and effectful? (not (and (set? caps) (seq caps))))
            {:verdict :reject :reason :oac/action-missing-capability
             :detail (str "effectful action " id " requires non-empty :capabilities set")}

            (and (contains? modes :validate-and-execute) (not (contains? modes :validate-only)))
            {:verdict :reject :reason :oac/action-missing-capability
             :detail (str "action " id " supporting :validate-and-execute must also support :validate-only")}

            bad-read {:verdict :reject :reason :oac/dangling-reference :detail (str "action " id " unknown :reads class " bad-read)}
            bad-write {:verdict :reject :reason :oac/dangling-reference :detail (str "action " id " unknown :writes class " bad-write)}
            bad-param {:verdict :reject :reason :oac/dangling-reference :detail (str "action " id " unknown param type " (second bad-param))}
            defcid (check-typed-cid :cid/definition-v2 defcid (str "action " id " :implementation-defcid"))
            :else nil))

        projection
        (let [bad-src (first (remove #(class-or-iface? env %) (:source-classes m)))]
          (cond
            bad-src {:verdict :reject :reason :oac/dangling-reference :detail (str "projection " id " unknown source class " bad-src)}
            (not (vector? (:loss-declaration m)))
            {:verdict :reject :reason :oac/invalid-module-header :detail (str "projection " id " requires :loss-declaration vector")}
            :else nil))

        nil))))

(defn dag-cycle?
  "Return true iff `surfaces` map {id {:depends-on [...]}} contains a cycle."
  [surfaces]
  (let [ids (set (keys surfaces))
        in-deg (into {} (map (fn [[id m]] [id (count (filter ids (:depends-on m)))]) surfaces))
        dependents (reduce (fn [acc [id m]]
                             (reduce (fn [a dep] (update a dep (fnil conj []) id)) acc (:depends-on m)))
                           {} surfaces)]
    (loop [q (vec (keep (fn [[id d]] (when (zero? d) id)) in-deg))
           deg in-deg
           visited 0]
      (if (empty? q)
        (not= visited (count surfaces))
        (let [u (first q)
              q' (subvec q 1)
              [q'' deg'] (reduce (fn [[qq dd] v]
                                   (let [nv (dec (get dd v 0))
                                         dd' (assoc dd v nv)]
                                     [(if (zero? nv) (conj qq v) qq) dd']))
                                 [q' deg]
                                 (get dependents u))]
          (recur q'' deg' (inc visited)))))))

(defn validate-module-invariants
  "Validate global conservation (1000 bp, 1264 projects) and DAG acyclicity over
   any module declaring SubsystemLayer or CompatSurface instances."
  [local-env]
  (let [layers (get-in local-env [:instances :aiueos/SubsystemLayer])
        surfaces (get-in local-env [:instances :aiueos/CompatSurface])]
    (when (or (seq layers) (seq surfaces))
      (let [layer-w-sum (reduce + 0 (map :layer-weight-bp (vals layers)))
            surf-w-sum (reduce + 0 (map :surface-weight-bp (vals surfaces)))
            layer-p-sum (reduce + 0 (map :otehon-project-count (vals layers)))
            surf-p-sum (reduce + 0 (map :otehon-project-count (vals surfaces)))
            surf-by-layer (group-by (comp :layer-ref val) surfaces)
            bad-layer-w (some (fn [[lid lm]]
                                (let [sw (reduce + 0 (map (comp :surface-weight-bp val) (get surf-by-layer lid)))]
                                  (when (not= sw (:layer-weight-bp lm))
                                    [lid (:layer-weight-bp lm) sw])))
                              layers)
            bad-layer-p (some (fn [[lid lm]]
                                (let [sp (reduce + 0 (map (comp :otehon-project-count val) (get surf-by-layer lid)))]
                                  (when (not= sp (:otehon-project-count lm))
                                    [lid (:otehon-project-count lm) sp])))
                              layers)
            bad-dep (some (fn [[sid sm]]
                            (some (fn [dep]
                                    (when-not (contains? surfaces dep) [sid dep]))
                                  (:depends-on sm)))
                          surfaces)]
        (cond
          (and (seq layers) (not= 1000 layer-w-sum))
          {:verdict :reject :reason :aiueos/weight-sum-mismatch
           :detail (str "layer weight sum=" layer-w-sum ", expected 1000")}

          (and (seq surfaces) (not= 1000 surf-w-sum))
          {:verdict :reject :reason :aiueos/weight-sum-mismatch
           :detail (str "surface weight sum=" surf-w-sum ", expected 1000")}

          bad-layer-w
          {:verdict :reject :reason :aiueos/weight-sum-mismatch
           :detail (str "layer " (first bad-layer-w) " declared weight " (second bad-layer-w) " != surface sum " (nth bad-layer-w 2))}

          (and (seq layers) (not= 1264 layer-p-sum))
          {:verdict :reject :reason :aiueos/weight-sum-mismatch
           :detail (str "layer project sum=" layer-p-sum ", expected 1264")}

          (and (seq surfaces) (not= 1264 surf-p-sum))
          {:verdict :reject :reason :aiueos/weight-sum-mismatch
           :detail (str "surface project sum=" surf-p-sum ", expected 1264")}

          bad-layer-p
          {:verdict :reject :reason :aiueos/weight-sum-mismatch
           :detail (str "layer " (first bad-layer-p) " declared project count " (second bad-layer-p) " != surface sum " (nth bad-layer-p 2))}

          bad-dep
          {:verdict :reject :reason :oac/dangling-reference
           :detail (str "surface " (first bad-dep) " depends on unknown surface " (second bad-dep))}

          (and (seq surfaces) (dag-cycle? surfaces))
          {:verdict :reject :reason :aiueos/dependency-cycle
           :detail "CompatSurface :depends-on graph contains a cycle"}

          :else nil)))))

(defn load-and-validate-module [file-path seen]
  (let [src (slurp file-path)
        parsed (read-pure-forms src)]
    (if (= :reject (:verdict parsed))
      parsed
      (let [forms (:forms parsed)
            root (first forms)]
        (cond
          (not= 1 (count forms))
          {:verdict :reject :reason :oac/invalid-module-header :detail "module must contain exactly one top-level (ontology ...) form"}
          (not (and (list? root) (= 'ontology (first root)) (symbol? (second root))))
          {:verdict :reject :reason :oac/invalid-module-header :detail "top-level form must be (ontology <symbol> ...)"}
          :else
          (let [ipld (form->ipld root)
                bytes (encode-dag-cbor ipld)
                cid (cid-of bytes)
                [hdr decls] (split-header-and-decls (drop 2 root))
                imp-res (load-imports (:imports hdr) seen)]
            (if (= :reject (:verdict imp-res))
              imp-res
              (let [local-env (collect-declarations decls)
                    full-env (merge-env (:env imp-res) local-env)
                    bad-decl (first (keep #(validate-decl full-env %) decls))
                    bad-inv (when-not bad-decl (validate-module-invariants local-env))]
                (if-let [bad (or bad-decl bad-inv)]
                  bad
                  {:verdict :accept
                   :module (second root)
                   :cid cid
                   :bytes (alength bytes)
                   :decls (count decls)
                   :local-env local-env
                   :env full-env})))))))))

;; ============================================================================
;; 4. Ontology-Driven Gap / ISA Parity / TOC / Dijkstra Calculator
;; ============================================================================

(defn isa-state->bp [weight state]
  (case state
    :ready-bounded weight
    :implemented-partial (quot weight 2)
    :direction-measured (quot weight 4)
    0))

(defn compute-transitive-downstream
  "Given surfaces map {id {:depends-on [...]}}, return {id #{downstream-ids...}}."
  [surfaces]
  (let [rev-adj (reduce (fn [acc [id sm]]
                          (reduce (fn [a dep] (update a dep (fnil conj #{}) id)) acc (:depends-on sm)))
                        {} surfaces)]
    (into {}
          (for [id (keys surfaces)]
            [id (loop [frontier (vec (get rev-adj id #{}))
                       visited #{}]
                  (if (empty? frontier)
                    visited
                    (let [u (peek frontier)
                          f' (pop frontier)]
                      (if (contains? visited u)
                        (recur f' visited)
                        (recur (into f' (remove visited (get rev-adj u #{})))
                               (conj visited u))))))]))))

(defn compute-prerequisite-closure
  "Return transitive prerequisite closure set including target-ids."
  [surfaces target-ids]
  (loop [frontier (vec target-ids)
         visited #{}]
    (if (empty? frontier)
      visited
      (let [u (peek frontier)
            f' (pop frontier)]
        (if (contains? visited u)
          (recur f' visited)
          (recur (into f' (remove visited (get-in surfaces [u :depends-on] [])))
                 (conj visited u)))))))

(defn dijkstra-from-start
  "Standard Dijkstra over the surface dependency DAG from virtual :start.
   Edge (:start -> root) has cost effort-cost(root) for roots with empty :depends-on.
   Edge (u -> v) exists when u in depends-on(v) and has cost effort-cost(v).
   Returns {:dist {id cost} :prev {id prev-id}}."
  [surfaces]
  (let [roots (sort (keep (fn [[id sm]] (when (empty? (:depends-on sm)) id)) surfaces))
        fwd-adj (reduce (fn [acc [id sm]]
                          (reduce (fn [a dep] (update a dep (fnil conj []) id)) acc (:depends-on sm)))
                        {} surfaces)
        init-dist (into {:start 0} (for [r roots] [r (get-in surfaces [r :effort-cost])]))
        init-prev (into {} (for [r roots] [r :start]))]
    (loop [unvisited (set (keys surfaces))
           dist init-dist
           prev init-prev]
      (let [candidates (filter #(contains? dist %) unvisited)]
        (if (empty? candidates)
          {:dist dist :prev prev}
          (let [u (first (sort-by (fn [id] [(get dist id) (str id)]) candidates))
                du (get dist u)
                unv' (disj unvisited u)
                [dist' prev'] (reduce
                               (fn [[d p] v]
                                 (let [alt (+ du (get-in surfaces [v :effort-cost]))
                                       cur (get d v Long/MAX_VALUE)]
                                   (if (< alt cur)
                                     [(assoc d v alt) (assoc p v u)]
                                     [d p])))
                               [dist prev]
                               (sort (get fwd-adj u [])))]
            (recur unv' dist' prev')))))))

(defn reconstruct-path [prev target]
  (loop [cur target acc []]
    (if (or (nil? cur) (= cur :start))
      (vec (reverse acc))
      (recur (get prev cur) (conj acc cur)))))

(defn compute-gap-report [compat-res]
  (let [local (:local-env compat-res)
        layers (get-in local [:instances :aiueos/SubsystemLayer])
        surfaces (get-in local [:instances :aiueos/CompatSurface])
        milestones (get-in local [:instances :aiueos/RoadmapPhase])
        constraints (get-in local [:instances :aiueos/SelfhostConstraint])
        baseline (first (vals (get-in local [:instances :aiueos/OtehonBaseline])))
        ref-machine (first (vals (get-in local [:instances :aiueos/ReferenceMachine])))
        layer-ids (sort-by #(get-in layers [% :layer-code]) (keys layers))

        ;; Per-layer summary
        layer-rows
        (mapv (fn [lid]
                (let [lm (get layers lid)
                      cs (filter #(= lid (:layer-ref (val %))) surfaces)
                      w (reduce + 0 (map (comp :surface-weight-bp val) cs))
                      strict (reduce + 0 (map (comp :strict-compat-bp val) cs))
                      qemu (reduce + 0 (map (comp :foundation-qemu-bp val) cs))
                      proj (reduce + 0 (map (comp :otehon-project-count val) cs))]
                  {:layer (name lid)
                   :code (:layer-code lm)
                   :name (:display-name lm)
                   :weight_bp w
                   :strict_compat_bp strict
                   :foundation_qemu_bp qemu
                   :remaining_gap_bp (- w strict)
                   :otehon_projects proj
                   :surface_count (count cs)
                   :primary_track (str (:primary-track lm))}))
              layer-ids)

        total-weight (reduce + 0 (map :weight_bp layer-rows))
        total-strict (reduce + 0 (map :strict_compat_bp layer-rows))
        total-qemu (reduce + 0 (map :foundation_qemu_bp layer-rows))
        total-remaining (- total-weight total-strict)
        total-projects (reduce + 0 (map :otehon_projects layer-rows))

        ;; Gap-kind breakdown
        gap-kinds [:closed :missing :c-bound :x86-only :qemu-only :abi-divergent :compiler-blocked]
        gap-kind-rows
        (mapv (fn [gk]
                (let [cs (filter #(= gk (:gap-kind (val %))) surfaces)
                      w (reduce + 0 (map (comp :surface-weight-bp val) cs))
                      s (reduce + 0 (map (comp :strict-compat-bp val) cs))]
                  {:gap_kind (name gk)
                   :surface_count (count cs)
                   :weight_bp w
                   :strict_compat_bp s
                   :remaining_gap_bp (- w s)}))
              gap-kinds)

        ;; ISA Parity Gap (x86_64 vs AArch64)
        x86-bp (reduce + 0 (map (fn [[_ sm]] (isa-state->bp (:surface-weight-bp sm) (:isa-x86-64-state sm))) surfaces))
        a64-bp (reduce + 0 (map (fn [[_ sm]] (isa-state->bp (:surface-weight-bp sm) (:isa-aarch64-state sm))) surfaces))
        isa-parity {:x86_64_readiness_bp x86-bp
                    :aarch64_readiness_bp a64-bp
                    :isa_parity_delta_bp (- x86-bp a64-bp)
                    :x86_64_non_missing_surfaces (count (remove #(= :missing (:isa-x86-64-state (val %))) surfaces))
                    :aarch64_non_missing_surfaces (count (remove #(= :missing (:isa-aarch64-state (val %))) surfaces))}

        ;; C-free selfhost purity metrics (surface-level + measured Wave 6 LOC)
        cfree-surfaces (filter #(:selfhost-c-free (val %)) surfaces)
        cbound-surfaces (filter #(= :c-bound (:gap-kind (val %))) surfaces)
        kotoba-loc 67496
        c-asm-loc 65239
        cljk-loc 25031
        c-free-purity {:c_free_surface_count (count cfree-surfaces)
                       :c_free_surface_weight_bp (reduce + 0 (map (comp :surface-weight-bp val) cfree-surfaces))
                       :c_bound_surface_count (count cbound-surfaces)
                       :c_bound_surface_weight_bp (reduce + 0 (map (comp :surface-weight-bp val) cbound-surfaces))
                       :os_aiueos_kotoba_loc kotoba-loc
                       :os_aiueos_c_asm_loc c-asm-loc
                       :os_aiueos_cljk_loc cljk-loc
                       :os_aiueos_kernel_c_asm_loc 29003
                       :os_aiueos_aarch64_kotoba_loc 1110
                       :os_aiueos_aarch64_c_asm_loc 1131
                       :os_aiueos_aarch64_kotoba_over_kotoba_plus_c_bp (quot (* 1110 1000) (+ 1110 1131))
                       :os_aiueos_x86_64_7735hs_kotoba_loc 1582
                       :kotoba_over_kotoba_plus_c_bp (quot (* kotoba-loc 1000) (+ kotoba-loc c-asm-loc))
                       :kotoba_over_all_code_bp (quot (* kotoba-loc 1000) (+ kotoba-loc c-asm-loc cljk-loc))
                       :amu_provenance_objects 110
                       :legacy_compiler1_objects 0
                       :amu_provenance_purity_bp (quot (* 110 1000) 110)}

        ;; TOC Bottleneck Ranking over Dependency DAG
        downstream-map (compute-transitive-downstream surfaces)
        toc-ranking
        (->> surfaces
             (map (fn [[sid sm]]
                    (let [dg (- (:surface-weight-bp sm) (:strict-compat-bp sm))
                          ds (get downstream-map sid #{})
                          tg (reduce + 0 (map (fn [d]
                                                (let [dm (get surfaces d)]
                                                  (- (:surface-weight-bp dm) (:strict-compat-bp dm))))
                                              ds))]
                      {:surface (str sid)
                       :layer (name (:layer-ref sm))
                       :track (str (:target-track sm))
                       :linear_issue (:linear-issue sm)
                       :direct_gap_bp dg
                       :transitive_blocked_gap_bp tg
                       :total_toc_impact_bp (+ dg tg)
                       :downstream_surface_count (count ds)
                       :risk_weight (:risk-weight sm)
                       :gap_kind (name (:gap-kind sm))})))
             (sort-by (fn [r] [(- (:total_toc_impact_bp r))
                               (- (:direct_gap_bp r))
                               (- (:risk_weight r))
                               (:surface r)]))
             vec)

        ;; Dijkstra shortest-cost critical paths to M1..M5
        {:keys [dist prev]} (dijkstra-from-start surfaces)
        phase-ids (sort-by #(get-in milestones [% :phase-code]) (keys milestones))
        dijkstra-milestones
        (mapv (fn [pid]
                (let [pm (get milestones pid)
                      exits (:exit-surfaces pm)
                      ;; Pick the terminal exit surface with highest Dijkstra cost (critical bottleneck for milestone)
                      ;; and also record min-cost exit surface + full closure cost
                      exit-costs (sort-by (fn [e] [(- (get dist e 0)) (str e)]) exits)
                      crit-exit (first exit-costs)
                      min-exit (last exit-costs)
                      crit-path (reconstruct-path prev crit-exit)
                      closure (compute-prerequisite-closure surfaces exits)
                      closure-effort (reduce + 0 (map #(get-in surfaces [% :effort-cost]) closure))
                      closure-gap (reduce + 0 (map (fn [s]
                                                     (let [sm (get surfaces s)]
                                                       (- (:surface-weight-bp sm) (:strict-compat-bp sm))))
                                                   closure))]
                  {:milestone (:phase-code pm)
                   :target_strict_bp (:target-strict-bp pm)
                   :critical_exit_surface (str crit-exit)
                   :dijkstra_critical_cost (get dist crit-exit)
                   :dijkstra_critical_path (mapv str crit-path)
                   :dijkstra_min_exit_surface (str min-exit)
                   :dijkstra_min_exit_cost (get dist min-exit)
                   :closure_surface_count (count closure)
                   :closure_total_effort closure-effort
                   :closure_remaining_gap_bp closure-gap
                   :oracle_vm_profile (name (:oracle-vm-profile pm))}))
              phase-ids)]

    {:ontology_cid (:cid compat-res)
     :ontology_bytes (:bytes compat-res)
     :baseline {:product (:product-name baseline)
                :lineage_branch (:lineage-branch baseline)
                :repo_commit_sha (:repo-commit-sha baseline)
                :manifest_projects (:manifest-project-total baseline)
                :oracle_vm_profile (name (:oracle-vm-profile baseline))
                :runtime_fallback_allowed (:runtime-fallback-allowed baseline)}
     :reference_machine (when ref-machine
                          {:display_name (:display-name ref-machine)
                           :owner_confirmed_date (:owner-confirmed-date ref-machine)
                           :target_isa (name (:target-isa ref-machine))
                           :cpu_model (:cpu-model ref-machine)
                           :gpu_model (:gpu-model ref-machine)
                           :storage_layout (:storage-layout ref-machine)
                           :storage_sector_format (name (:storage-sector-format ref-machine))
                           :gpt_partition_count (:gpt-partition-count ref-machine)
                           :nic_drivers (:nic-drivers ref-machine)
                           :secure_boot_keys (:secure-boot-keys ref-machine)
                           :physical_p5_verified (:physical-p5-verified ref-machine)
                           :requires_owner_physical_gate (:requires-owner-physical-gate ref-machine)})
     :totals {:weight_bp total-weight
              :strict_compat_bp total-strict
              :foundation_qemu_bp total-qemu
              :remaining_gap_bp total-remaining
              :otehon_manifest_projects total-projects
              :layer_count (count layer-rows)
              :surface_count (count surfaces)
              :constraint_count (count constraints)}
     :layers layer-rows
     :gap_kinds gap-kind-rows
     :isa_parity isa-parity
     :c_free_purity c-free-purity
     :toc_top5 (subvec toc-ranking 0 (min 5 (count toc-ranking)))
     :dijkstra_milestones dijkstra-milestones}))

(defn cross-check-native-constants [report compat-res]
  (when (.exists (io/file native-gap-path))
    (let [src (slurp native-gap-path)
          layers-m (re-find #"(?s)\(defn- canonical-layers \[\] :document\s+\(document-edn-read\s+\"(.*?)\"\)\)" src)
          sa-m (re-find #"(?s)\(defn- canonical-surfaces-a \[\] :document\s+\(document-edn-read\s+\"(.*?)\"\)\)" src)
          sb-m (re-find #"(?s)\(defn- canonical-surfaces-b \[\] :document\s+\(document-edn-read\s+\"(.*?)\"\)\)" src)
          native-layers (when layers-m (edn/read-string (second layers-m)))
          native-surfs (when (and sa-m sb-m)
                         (vec (concat (edn/read-string (second sa-m))
                                      (edn/read-string (second sb-m)))))
          local (:local-env compat-res)
          surfaces (get-in local [:instances :aiueos/CompatSurface])
          layer-ids (sort-by #(get-in local [:instances :aiueos/SubsystemLayer % :layer-code])
                             (keys (get-in local [:instances :aiueos/SubsystemLayer])))
          layer-idx (into {} (map-indexed (fn [i lid] [lid i]) layer-ids))
          ;; Order surfaces deterministically matching native-ds: by layer index then declaration order
          ;; Extract declaration order from raw ontology file
          raw-root (first (:forms (read-pure-forms (slurp compat-ontology-path))))
          ordered-sids (->> (drop 2 raw-root)
                            (filter #(and (list? %) (= 'instance (first %)) (= :aiueos/CompatSurface (second %))))
                            (mapv #(nth % 2)))
          sid-idx (into {} (map-indexed (fn [i sid] [sid i]) ordered-sids))
          expected-layers (mapv (fn [l] [(:weight_bp l) (:otehon_projects l)]) (:layers report))
          expected-surfs (mapv (fn [sid]
                                 (let [sm (get surfaces sid)]
                                   [(get layer-idx (:layer-ref sm))
                                    (:surface-weight-bp sm)
                                    (:strict-compat-bp sm)
                                    (:foundation-qemu-bp sm)
                                    (:otehon-project-count sm)
                                    (:gap-kind sm)
                                    (:selfhost-c-free sm)
                                    (:isa-x86-64-state sm)
                                    (:isa-aarch64-state sm)
                                    (:effort-cost sm)
                                    (:risk-weight sm)
                                    (case (:milestone sm) :m1 1 :m2 2 :m3 3 :m4 4 :m5 5)
                                    (mapv sid-idx (:depends-on sm))]))
                               ordered-sids)
          checks [["total-strict-compat-bp" (get-in report [:totals :strict_compat_bp])]
                  ["total-foundation-qemu-bp" (get-in report [:totals :foundation_qemu_bp])]
                  ["total-remaining-gap-bp" (get-in report [:totals :remaining_gap_bp])]
                  ["total-otehon-projects" (get-in report [:totals :otehon_manifest_projects])]
                  ["isa-x86-64-bp" (get-in report [:isa_parity :x86_64_readiness_bp])]
                  ["isa-aarch64-bp" (get-in report [:isa_parity :aarch64_readiness_bp])]
                  ["c-free-kotoba-ratio-bp" (get-in report [:c_free_purity :kotoba_over_kotoba_plus_c_bp])]
                  ["toc-top1-impact-bp" (get-in report [:toc_top5 0 :total_toc_impact_bp])]
                  ["dijkstra-dist-to" (get-in report [:dijkstra_milestones 0 :dijkstra_critical_cost])]]]
      {:layers_exact_match (= expected-layers native-layers)
       :surfaces_exact_match (= expected-surfs native-surfs)
       :surface_count_matched (count native-surfs)
       :fn_checks (mapv (fn [[fn-name expected]]
                          {:fn fn-name
                           :expected expected
                           :native_fn_present (str/includes? src (str "(defn " fn-name))})
                        checks)})))

;; ============================================================================
;; 5. CLI Runners (check / compute)
;; ============================================================================

(def failures (atom []))

(defn report! [ok? label & [detail]]
  (println (if ok? "PASS" "FAIL") label (if detail (pr-str detail) ""))
  (when-not ok? (swap! failures conj label)))

(defn parse-manifest [path]
  (let [res (read-pure-forms (slurp path))]
    (when (= :reject (:verdict res))
      (throw (ex-info "manifest failed L0 pure-form check" res)))
    (let [root (first (:forms res))
          _ (when-not (and (list? root) (= 'oac-conformance-manifest (first root)))
              (throw (ex-info "invalid manifest head" {:head (first root)})))
          m (clause-map (drop 2 root))
          cases (mapv (fn [c]
                        (let [cm (clause-map (drop 2 c))]
                          (assoc cm :id (second c))))
                      (:cases m))]
      (assoc m :cases cases :cid (cid-of (encode-dag-cbor (form->ipld root)))))))

(defn run-check []
  (let [manifest (parse-manifest (conf-path "manifest.kotoba"))]
    (report! (valid-cidv1-base32? (:cid manifest))
             "manifest: manifest.kotoba is pure S-form and encodes to canonical DAG-CBOR CIDv1"
             {:cid (:cid manifest) :cases (count (:cases manifest))})

    ;; Validate canonical compatibility ontology + comment/whitespace CID invariance
    (let [compat-res (load-and-validate-module (:compat-ontology manifest) #{(:compat-ontology manifest)})
          with-comment (str "; extra comment\n\n" (slurp (:compat-ontology manifest)) "\n; trailing\n")
          p2 (read-pure-forms with-comment)
          cid2 (when (= :ok (:verdict p2)) (cid-of (encode-dag-cbor (form->ipld (first (:forms p2))))))]
      (report! (= :accept (:verdict compat-res))
               "compat ontology: lang/aiueos-aosp-compat-ontology.kotoba passes L0 + L1 + domain invariants"
               (select-keys compat-res [:verdict :module :cid :bytes :decls :reason :detail]))
      (report! (and (= :accept (:verdict compat-res)) (= (:cid compat-res) cid2))
               "compat ontology L0: canonical DAG-CBOR :cid/ontology CIDv1 is invariant under comments/whitespace"
               {:cid (:cid compat-res)}))

    ;; Execute all positive & negative fixtures
    (doseq [{:keys [id kind expected-reason file]} (:cases manifest)]
      (let [fpath (conf-path file)
            res (load-and-validate-module fpath #{fpath})]
        (if (= kind :accept)
          (report! (= :accept (:verdict res))
                   (str "case " id " (accept)")
                   (select-keys res [:verdict :cid :bytes :reason :detail]))
          (report! (and (= :reject (:verdict res)) (= expected-reason (:reason res)))
                   (str "case " id " (reject " expected-reason ")")
                   (select-keys res [:verdict :reason :detail])))))

    ;; Distinct negative rejection codes
    (let [neg-reasons (map :expected-reason (filter #(= :reject (:kind %)) (:cases manifest)))]
      (report! (= (count neg-reasons) (count (set neg-reasons)))
               "conformance: every negative fixture tests a distinct fail-closed rejection code"
               {:count (count neg-reasons) :reasons (vec neg-reasons)}))

    (println)
    (if (seq @failures)
      (do (println (count @failures) "FAILED") (System/exit 1))
      (println "ALL PASS"))))

(defn print-markdown-summary [r]
  (println "\n## Markdown Summary (Deterministic Ontology-Driven Output)\n")
  (println (str "- **Ontology CIDv1 (`:cid/ontology`)**: `" (:ontology_cid r) "` (" (:ontology_bytes r) " bytes DAG-CBOR)"))
  (when-let [rm (:reference_machine r)]
    (println (str "- **Owner-Confirmed Reference Machine (" (:owner_confirmed_date rm) ")**: `" (:cpu_model rm) "` / `" (:gpu_model rm) "` / `" (:storage_layout rm) "` / `" (:nic_drivers rm) "` / `" (:secure_boot_keys rm) "` (`physical_p5_verified=" (:physical_p5_verified rm) "`, `requires_owner_physical_gate=" (:requires_owner_physical_gate rm) "`)")))
  (println (str "- **Strict Compat Score**: `" (get-in r [:totals :strict_compat_bp]) " / 1000 bp` (" (format "%.1f%%" (/ (double (get-in r [:totals :strict_compat_bp])) 10.0)) ")"))
  (println (str "- **Remaining Gap**: `" (get-in r [:totals :remaining_gap_bp]) " / 1000 bp` (" (format "%.1f%%" (/ (double (get-in r [:totals :remaining_gap_bp])) 10.0)) ")"))
  (println (str "- **Foundation / QEMU Progress (separate, NEVER summed)**: `" (get-in r [:totals :foundation_qemu_bp]) " / 1000 bp` (" (format "%.1f%%" (/ (double (get-in r [:totals :foundation_qemu_bp])) 10.0)) ")"))
  (println (str "- **Otehon Manifest Projects Partitioned**: `" (get-in r [:totals :otehon_manifest_projects]) "` across `" (get-in r [:totals :surface_count]) "` surfaces"))
  (println (str "- **ISA Parity (`x86_64` vs `AArch64`)**: `x86_64=" (get-in r [:isa_parity :x86_64_readiness_bp]) " bp` vs `AArch64=" (get-in r [:isa_parity :aarch64_readiness_bp]) " bp` (`delta=" (get-in r [:isa_parity :isa_parity_delta_bp]) " bp`)"))
  (println (str "- **C-Free Selfhost Purity (`os/aiueos/`)**: `Kotoba/(Kotoba+C/asm) = " (get-in r [:c_free_purity :kotoba_over_kotoba_plus_c_bp]) " bp` (67,496 vs 65,239 LOC; `aarch64/` = " (get-in r [:c_free_purity :os_aiueos_aarch64_kotoba_over_kotoba_plus_c_bp]) " bp, 1,110 vs 1,131 LOC), `Amu provenance = " (get-in r [:c_free_purity :amu_provenance_purity_bp]) " bp` (110/110)"))
  (println "\n### L0-L9 Layer Table\n")
  (println "| Layer | Weight (bp) | Strict (bp) | Foundation/QEMU (bp) | Remaining Gap (bp) | Otehon Projects | Surfaces |")
  (println "| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
  (doseq [l (:layers r)]
    (println (format "| %s | %d | %d | %d | %d | %d | %d |"
                     (:code l) (:weight_bp l) (:strict_compat_bp l) (:foundation_qemu_bp l)
                     (:remaining_gap_bp l) (:otehon_projects l) (:surface_count l))))
  (println "\n### TOC Top-5 System Constraints\n")
  (println "| Rank | Surface | Direct Gap (bp) | Transitive Blocked (bp) | Total Impact (bp) | Downstream Surfaces | Track |")
  (println "| ---: | --- | ---: | ---: | ---: | ---: | --- |")
  (doseq [[idx row] (map-indexed vector (:toc_top5 r))]
    (println (format "| %d | `%s` | %d | %d | %d | %d | `%s` (%s) |"
                     (inc idx) (:surface row) (:direct_gap_bp row) (:transitive_blocked_gap_bp row)
                     (:total_toc_impact_bp row) (:downstream_surface_count row) (:track row) (:linear_issue row))))
  (println "\n### Dijkstra Critical Paths to Milestones M1-M5\n")
  (println "| Milestone | Target Strict (bp) | Critical Exit | Dijkstra Cost | Closure Effort | Critical Path |")
  (println "| --- | ---: | --- | ---: | ---: | --- |")
  (doseq [m (:dijkstra_milestones r)]
    (println (format "| %s | %d | `%s` | %d | %d | %s |"
                     (:milestone m) (:target_strict_bp m) (:critical_exit_surface m)
                     (:dijkstra_critical_cost m) (:closure_total_effort m)
                     (str/join " -> " (map #(str "`" % "`") (:dijkstra_critical_path m)))))))

(defn run-compute []
  (let [res (load-and-validate-module compat-ontology-path #{compat-ontology-path})]
    (when-not (= :accept (:verdict res))
      (println "FAIL compat ontology validation:" (pr-str res))
      (System/exit 1))
    (let [report (compute-gap-report res)
          native-xcheck (cross-check-native-constants report res)]
      (println (json/generate-string report {:pretty true}))
      (print-markdown-summary report)
      (when native-xcheck
        (println "\n### Amu Native Module 1:1 Cross-Check\n")
        (println (str "  layers_exact_match   : " (:layers_exact_match native-xcheck)))
        (println (str "  surfaces_exact_match : " (:surfaces_exact_match native-xcheck)
                      " (" (:surface_count_matched native-xcheck) " surfaces)"))
        (doseq [c (:fn_checks native-xcheck)]
          (println (format "  %-28s expected=%-5d native_fn=%s"
                           (:fn c) (:expected c) (:native_fn_present c))))
        (when-not (and (:layers_exact_match native-xcheck)
                       (:surfaces_exact_match native-xcheck)
                       (every? :native_fn_present (:fn_checks native-xcheck)))
          (println "FAIL native Amu dataset/function cross-check mismatch in" native-gap-path)
          (System/exit 1))))))

(let [[cmd] *command-line-args*]
  (case (or cmd "check")
    "check" (run-check)
    "compute" (run-compute)
    (do (println "Usage: bb scripts/check-aiueos-aosp-compat-oac.bb [check|compute]")
        (System/exit 2))))
