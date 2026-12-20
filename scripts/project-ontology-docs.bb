#!/usr/bin/env bb
;; Deterministic Markdown Spec & ADR Projector + Fail-Closed Drift Gate (KOTOBA-985).
;;
;; Implements projection contract :kotoba/spec-markdown (lang/ontology-as-code-docs.kotoba):
;;   Canonical Kotoba S-form SSOT (.kotoba) -> deterministic generated Markdown (.md)
;;   stamped with exact source Ontology DAG-CBOR CID and DO NOT EDIT BY HAND guard.
;;
;; Hosted tooling (Babashka); native Amu validators live in
;; native/src/kotoba/lang/spec_markdown.kotoba and native/check/kotoba/lang/spec_markdown_check.kotoba.
;;
;; Usage (from repository root):
;;   bb scripts/project-ontology-docs.bb generate [--spec lang/specs/ontology-as-code.kotoba]
;;   bb scripts/project-ontology-docs.bb check    [--spec lang/specs/ontology-as-code.kotoba] [--target PATH]

(ns project-ontology-docs
  (:require [clojure.edn :as edn]
            [clojure.java.io :as io]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]))

(def default-specs
  ["lang/specs/ontology-as-code.kotoba"
   "lang/specs/ontology-as-code-inc-ripo.kotoba"])

;; ============================================================================
;; 1. Base32 / CIDv1 / Strict DAG-CBOR (exact lang/pure-form.ipldsch encoding)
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
;; 2. L0 Pure Kotoba S-Form Lexical Purity Guard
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
;; 3. L1 Module Loader, Referential Integrity & Spec/ADR Validation
;; ============================================================================

(def allowed-decl-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection
     spec-document spec-section decision-record non-goal migration-phase})

(def allowed-adr-statuses
  #{:proposed :accepted :superseded :deprecated :rejected})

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

(defn non-empty-str? [x]
  (and (string? x) (not (str/blank? x))))

(defn non-empty-str-vec? [x]
  (and (vector? x) (seq x) (every? non-empty-str? x)))

(defn valid-adr-key? [x]
  (and (non-empty-str? x)
       (boolean (re-matches #"^[a-zA-Z0-9._-]+/[a-zA-Z0-9._-]+:[^\s]+$" x))))

(defn empty-env []
  {:datatypes {} :interfaces {} :classes {} :properties {} :relations {}
   :qualifications {} :forbidden-claims {} :claims {} :instances {}
   :invariants {} :actions {} :rulesets {} :projections {}
   :spec-documents {} :spec-sections {} :decision-records {}
   :non-goals {} :migration-phases {}
   :ordered []
   :module-cids []})

(defn collect-declarations [source-path decls]
  (reduce
   (fn [env d]
     (if-not (and (list? d) (symbol? (first d)))
       env
       (let [h (first d)
             [id m] (if (= h 'instance)
                      [(nth d 2) (assoc (clause-map (drop 3 d)) :class (second d))]
                      [(second d) (clause-map (drop 2 d))])
             entry {:head h :id id :clauses m :source source-path}
             env (update env :ordered conj entry)]
         (case h
           datatype (update env :datatypes assoc id m)
           interface (update env :interfaces assoc id m)
           class (update env :classes assoc id m)
           property (update env :properties assoc id m)
           relation (update env :relations assoc id m)
           qualification-state (update env :qualifications assoc id m)
           forbidden-claim (update env :forbidden-claims assoc id m)
           claim (update env :claims assoc id m)
           instance (update env :instances assoc id m)
           invariant (update env :invariants assoc id m)
           action (update env :actions assoc id m)
           ruleset (update env :rulesets assoc id m)
           projection (update env :projections assoc id m)
           spec-document (update env :spec-documents assoc id m)
           spec-section (update env :spec-sections assoc id m)
           decision-record (update env :decision-records assoc id m)
           non-goal (update env :non-goals assoc id m)
           migration-phase (update env :migration-phases assoc id m)
           env))))
   (empty-env)
   decls))

(defn merge-env [a b]
  (let [map-keys [:datatypes :interfaces :classes :properties :relations
                  :qualifications :forbidden-claims :claims :instances
                  :invariants :actions :rulesets :projections
                  :spec-documents :spec-sections :decision-records
                  :non-goals :migration-phases]]
    (-> (reduce (fn [acc k] (assoc acc k (merge (get a k) (get b k)))) {} map-keys)
        (assoc :ordered (into (vec (:ordered a)) (:ordered b)))
        (assoc :module-cids (into (vec (:module-cids a)) (:module-cids b))))))

(defn any-declared-id? [env id]
  (some #(contains? (get env %) id)
        [:datatypes :interfaces :classes :properties :relations
         :qualifications :forbidden-claims :claims :instances
         :invariants :actions :rulesets :projections
         :spec-documents :spec-sections :decision-records
         :non-goals :migration-phases]))

(defn validate-doc-decl [env d]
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
        spec-document
        (let [bad-sec (first (remove #(contains? (:spec-sections env) %) (:sections m)))
              bad-ng (first (remove #(contains? (:non-goals env) %) (:non-goals m)))
              bad-adr (first (remove #(contains? (:decision-records env) %) (:decision-records m)))
              bad-ph (first (remove #(contains? (:migration-phases env) %) (:migration-phases m)))
              proj (:projection m)]
          (cond
            (and (contains? m :adr-key) (not (valid-adr-key? (:adr-key m))))
            {:verdict :reject :reason :oac/invalid-adr-key :detail (str "spec-document " id " invalid repo:path :adr-key " (pr-str (:adr-key m)))}
            (not (non-empty-str? (:title m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :title")}
            (not (non-empty-str? (:schema-version m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :schema-version")}
            (not (contains? (:qualifications env) (:status m)))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown :status " (:status m))}
            (not (non-empty-str? (:authority m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :authority")}
            (not (non-empty-str? (:target-path m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :target-path")}
            (not (non-empty-str-vec? (:ontology-imports m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :ontology-imports vector")}
            (not (and (vector? (:sections m)) (seq (:sections m))))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-document " id " requires non-empty :sections vector")}
            (and proj (not (contains? (:projections env) proj)))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown :projection " proj)}
            bad-sec {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown section " bad-sec)}
            bad-ng {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown non-goal " bad-ng)}
            bad-adr {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown decision-record " bad-adr)}
            bad-ph {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-document " id " unknown migration-phase " bad-ph)}
            :else nil))

        spec-section
        (let [refs (:references m)
              bad-ref (first (remove #(any-declared-id? env %) refs))
              proj-ids (mapcat :ids (:project-from-ontology m))
              bad-proj-id (first (remove #(any-declared-id? env %) proj-ids))]
          (cond
            (not (integer? (:order m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-section " id " requires integer :order")}
            (not (non-empty-str? (:heading m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-section " id " requires non-empty :heading")}
            (not (non-empty-str? (:summary m)))
            {:verdict :reject :reason :oac/invalid-spec-document :detail (str "spec-section " id " requires non-empty :summary")}
            bad-ref
            {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-section " id " references unknown ontology ID " bad-ref)}
            bad-proj-id
            {:verdict :reject :reason :oac/dangling-reference :detail (str "spec-section " id " projection references unknown ontology ID " bad-proj-id)}
            :else nil))

        decision-record
        (let [sup (:superseded-by m)
              bad-claim (first (remove #(contains? (:claims env) %) (:governed-claims m)))
              bad-inv (first (remove #(contains? (:invariants env) %) (:governed-invariants m)))]
          (cond
            (and (contains? m :adr-key) (not (valid-adr-key? (:adr-key m))))
            {:verdict :reject :reason :oac/invalid-adr-key :detail (str "decision-record " id " invalid repo:path :adr-key " (pr-str (:adr-key m)))}
            (not (contains? allowed-adr-statuses (:status m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " invalid :status " (:status m))}
            (not (non-empty-str? (:context m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " requires non-empty :context")}
            (not (non-empty-str? (:decision m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " requires non-empty :decision")}
            (not (non-empty-str-vec? (:consequences m)))
            {:verdict :reject :reason :oac/invalid-decision-record :detail (str "decision-record " id " requires non-empty :consequences string vector")}
            (and (some? sup) (not (contains? (:decision-records env) sup)))
            {:verdict :reject :reason :oac/dangling-reference :detail (str "decision-record " id " unknown :superseded-by " sup)}
            bad-claim
            {:verdict :reject :reason :oac/dangling-reference :detail (str "decision-record " id " unknown governed claim " bad-claim)}
            bad-inv
            {:verdict :reject :reason :oac/dangling-reference :detail (str "decision-record " id " unknown governed invariant " bad-inv)}
            :else nil))

        non-goal
        (let [bad-inv (first (remove #(contains? (:invariants env) %) (:governed-invariants m)))]
          (cond
            (not (non-empty-str? (:statement m)))
            {:verdict :reject :reason :oac/invalid-non-goal :detail (str "non-goal " id " requires non-empty :statement")}
            (not (non-empty-str? (:rationale m)))
            {:verdict :reject :reason :oac/invalid-non-goal :detail (str "non-goal " id " requires non-empty :rationale")}
            bad-inv
            {:verdict :reject :reason :oac/dangling-reference :detail (str "non-goal " id " unknown governed invariant " bad-inv)}
            :else nil))

        migration-phase
        (cond
          (not (integer? (:order m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires integer :order")}
          (not (non-empty-str? (:title m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :title")}
          (not (non-empty-str-vec? (:preconditions m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :preconditions vector")}
          (not (non-empty-str-vec? (:deliverables m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :deliverables vector")}
          (not (non-empty-str? (:exit-gate m)))
          {:verdict :reject :reason :oac/invalid-migration-phase :detail (str "migration-phase " id " requires non-empty :exit-gate")}
          :else nil)

        nil))))

(declare load-module)

(defn load-imports [imports seen]
  (reduce
   (fn [acc imp-path]
     (if (= :reject (:verdict acc))
       acc
       (if (contains? @seen imp-path)
         acc
         (do
           (swap! seen conj imp-path)
           (let [res (load-module imp-path seen)]
             (if (= :reject (:verdict res))
               res
               (update acc :env merge-env (:env res))))))))
   {:env (empty-env)}
   imports))

(defn load-module [file-path seen]
  (if-not (.exists (io/file file-path))
    {:verdict :reject :reason :oac/dangling-reference :detail (str "missing ontology module file: " file-path)}
    (let [src (slurp file-path)
          parsed (read-pure-forms src)]
      (if (= :reject (:verdict parsed))
        parsed
        (let [forms (:forms parsed)
              root (first forms)]
          (cond
            (not= 1 (count forms))
            {:verdict :reject :reason :oac/invalid-module-header :detail (str file-path ": expected exactly one top-level (ontology ...) form")}
            (not (and (list? root) (= 'ontology (first root)) (symbol? (second root))))
            {:verdict :reject :reason :oac/invalid-module-header :detail (str file-path ": top-level form must be (ontology <symbol> ...)")}
            :else
            (let [ipld (form->ipld root)
                  bytes (encode-dag-cbor ipld)
                  cid (cid-of bytes)
                  [hdr decls] (split-header-and-decls (drop 2 root))
                  imp-res (load-imports (:imports hdr) seen)]
              (if (= :reject (:verdict imp-res))
                imp-res
                (let [local-env (-> (collect-declarations file-path decls)
                                    (assoc :module-cids [{:path file-path :module (str (second root)) :cid cid :bytes (alength bytes)}]))
                      full-env (merge-env (:env imp-res) local-env)
                      bad (first (keep #(validate-doc-decl full-env %) decls))]
                  (if bad
                    bad
                    {:verdict :accept
                     :path file-path
                     :module (second root)
                     :cid cid
                     :bytes (alength bytes)
                     :header hdr
                     :decls decls
                     :env full-env}))))))))))

;; ============================================================================
;; 4. Verbatim S-Form Extractor (Projects Canonical Examples Without Copying)
;; ============================================================================

(defn extract-sform-by-id
  "Extract the verbatim top-level declaration inside (ontology ...) whose
   second token matches `target-id` (e.g. `:t3-confinement` or `:action/admit-claim-revision`)."
  [^String src target-id]
  (let [target-str (pr-str target-id)
        n (count src)
        ;; Find occurrences of `(<head> <target-id>` outside strings/comments
        find-form
        (fn []
          (loop [i 0 in-str false esc false in-comment false]
            (if (>= i n)
              nil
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
                  (= c \()
                  (let [tail (subs src i (min n (+ i 80)))
                        m (re-find #"^\(([a-zA-Z0-9_-]+)\s+([^\s\)\]\}\"]+)" tail)]
                    (if (and m (= (nth m 2) target-str))
                      ;; Walk balanced parens from i
                      (let [end-idx
                            (loop [j i depth 0 s? false e? false cm? false]
                              (if (>= j n)
                                nil
                                (let [ch (.charAt src j)]
                                  (cond
                                    cm? (recur (inc j) depth false false (not= ch \newline))
                                    s? (cond
                                         e? (recur (inc j) depth true false false)
                                         (= ch \\) (recur (inc j) depth true true false)
                                         (= ch \") (recur (inc j) depth false false false)
                                         :else (recur (inc j) depth true false false))
                                    (= ch \;) (recur (inc j) depth false false true)
                                    (= ch \") (recur (inc j) depth true false false)
                                    (= ch \() (recur (inc j) (inc depth) false false false)
                                    (= ch \)) (if (= depth 1) (inc j) (recur (inc j) (dec depth) false false false))
                                    :else (recur (inc j) depth false false false)))))]
                        (when end-idx
                          (let [raw (subs src i end-idx)
                                ;; Compute leading indent on the line of `i`
                                line-start (let [nl (.lastIndexOf src "\n" (int i))] (if (< nl 0) 0 (inc nl)))
                                indent (- i line-start)
                                dedent (fn [line]
                                         (let [lead (count (take-while #(= % \space) line))
                                               strip (min indent lead)]
                                           (subs line strip)))]
                            (str/join "\n" (map dedent (str/split-lines raw))))))
                      (recur (inc i) false false false)))
                  :else (recur (inc i) false false false))))))]
    (find-form)))

;; ============================================================================
;; 5. Deterministic Markdown Renderer (:kotoba/spec-markdown)
;; ============================================================================

(defn md-escape-cell [s]
  (-> (str s)
      (str/replace "|" "\\|")
      (str/replace "\n" " ")))

(defn code-kw [k]
  (str "`" (pr-str k) "`"))

(defn code-list [ks]
  (if (seq ks)
    (str/join ", " (map code-kw ks))
    "—"))

(defn render-table [headers rows]
  (str "| " (str/join " | " headers) " |\n"
       "| " (str/join " | " (repeat (count headers) "---")) " |\n"
       (apply str (for [r rows]
                    (str "| " (str/join " | " (map md-escape-cell r)) " |\n")))))

(defn render-ontology-projection [env spec-doc proj]
  (let [kind (:kind proj)
        heading (:heading proj)
        intro (:intro proj)
        sb (StringBuilder.)]
    (when heading
      (.append sb (str "### " heading "\n\n")))
    (when intro
      (.append sb (str intro "\n\n")))
    (case kind
      :cid-datatypes
      (let [cids (filter #(and (= 'datatype (:head %))
                               (= "cid" (namespace (:id %))))
                         (:ordered env))
            rows (for [{:keys [id clauses]} cids]
                   [(code-kw id)
                    (code-kw (:codec clauses))
                    (code-kw (:multihash clauses))
                    (code-list (sort-by pr-str (:disjoint-from clauses)))
                    (:meaning clauses)])]
        (.append sb (render-table ["CID Datatype" "Codec" "Hash" "Disjoint From" "Meaning"] rows)))

      :core-classes
      (let [classes (filter #(= 'class (:head %)) (:ordered env))
            rows (for [{:keys [id clauses]} classes]
                   [(code-kw id)
                    (code-list (:extends clauses))
                    (code-list (:implements clauses))
                    (code-kw (:identity-kind clauses))
                    (:meaning clauses)])]
        (.append sb (render-table ["Class" "Extends" "Implements" "Identity Kind" "Meaning"] rows)))

      :relations
      (let [rels (filter #(= 'relation (:head %)) (:ordered env))
            rows (for [{:keys [id clauses]} rels]
                   [(code-kw id)
                    (code-kw (:domain clauses))
                    (code-kw (:range clauses))
                    (code-kw (:cardinality clauses))
                    (if (:inverse clauses) (code-kw (:inverse clauses)) "—")
                    (:meaning clauses)])]
        (.append sb (render-table ["Relation" "Domain" "Range" "Cardinality" "Inverse" "Meaning"] rows)))

      :invariants
      (let [invs (filter #(= 'invariant (:head %)) (:ordered env))
            rows (for [{:keys [id clauses]} invs]
                   [(code-kw id)
                    (code-kw (:layer clauses))
                    (code-kw (:code clauses))
                    (:meaning clauses)])]
        (.append sb (render-table ["Invariant" "Layer" "Rejection Code" "Normative Rule"] rows)))

      :qualification-states
      (let [qs (filter #(= 'qualification-state (:head %)) (:ordered env))
            rows (for [{:keys [id clauses]} qs]
                   [(code-kw id)
                    (if (:present-tense-allowed clauses) "`true`" "`false`")
                    (if (:requires-boundary clauses) "`true`" "`false`")
                    (:meaning clauses)])]
        (.append sb (render-table ["Qualification State" "Present Tense Allowed" "Requires Boundary" "Meaning"] rows)))

      :forbidden-claims
      (let [fcs (filter #(= 'forbidden-claim (:head %)) (:ordered env))
            rows (for [{:keys [id clauses]} fcs]
                   [(code-kw id)
                    (str/join ", " (map #(str "`\"" % "\"`") (:patterns clauses)))
                    (:reason clauses)])]
        (.append sb (render-table ["Forbidden Claim" "Refused Patterns" "Reason"] rows)))

      :projections
      (let [ps (filter #(= 'projection (:head %)) (:ordered env))
            rows (for [{:keys [id clauses]} ps]
                   [(code-kw id)
                    (code-kw (:target clauses))
                    (if (:route clauses) (str "`" (:route clauses) "`") "—")
                    (if (:media-type clauses) (str "`" (:media-type clauses) "`") "—")
                    (if (seq (:loss-declaration clauses))
                      (str/join "; " (:loss-declaration clauses))
                      "Lossless (`[]`)")])]
        (.append sb (render-table ["Projection" "Target" "Route" "Media Type" "Loss Declaration"] rows)))

      :example-forms
      (let [src-path (:source proj)
            src (slurp src-path)
            snippets (for [ex-id (:ids proj)]
                       (or (extract-sform-by-id src ex-id)
                           (throw (ex-info (str "example form not found: " ex-id)
                                           {:reason :oac/dangling-reference :source src-path :id ex-id}))))]
        (.append sb "```clojure\n")
        (.append sb (str/join "\n\n" snippets))
        (.append sb "\n```\n"))

      :conformance-manifest
      (let [mpath (:source proj)
            parsed (read-pure-forms (slurp mpath))
            _ (when (= :reject (:verdict parsed))
                (throw (ex-info "manifest failed L0 pure-form check" parsed)))
            root (first (:forms parsed))
            m (clause-map (drop 2 root))
            parse-cases (fn [xs] (mapv (fn [c] (assoc (clause-map (drop 2 c)) :id (second c))) xs))
            cases (parse-cases (:cases m))
            spec-cases (parse-cases (:spec-markdown-cases m))
            pos (filter #(= :accept (:kind %)) cases)
            neg (filter #(= :reject (:kind %)) cases)
            spec-pos (filter #(= :accept (:kind %)) spec-cases)
            spec-neg (filter #(not= :accept (:kind %)) spec-cases)]
        (.append sb (str "- **Core positive fixtures (" (count pos) "):**\n"))
        (doseq [{:keys [file description]} pos]
          (.append sb (str "  - `" file "` — " description "\n")))
        (.append sb (str "- **Core negative fixtures (" (count neg) ", each asserting a distinct fail-closed rejection code):**\n"))
        (doseq [{:keys [file expected-reason description]} neg]
          (.append sb (str "  - `" file "` -> `" (pr-str expected-reason) "` — " description "\n")))
        (when (seq spec-cases)
          (.append sb (str "- **Spec & ADR Markdown projection fixtures (" (count spec-cases) ": " (count spec-pos) " positive, " (count spec-neg) " negative):**\n"))
          (doseq [{:keys [file kind expected-reason description]} spec-cases]
            (if (= :accept kind)
              (.append sb (str "  - `" file "` (accept) — " description "\n"))
              (.append sb (str "  - `" file "` -> `" (pr-str expected-reason) "` — " description "\n"))))))

      :migration-phases
      (let [phase-ids (:migration-phases spec-doc)
            phases (sort-by :order (for [pid phase-ids]
                                     (assoc (get (:migration-phases env) pid) :id pid)))
            rows (for [{:keys [order title target-authorities preconditions deliverables exit-gate]} phases]
                   [(str "**Phase " order " (" title ")**")
                    (if (seq target-authorities)
                      (str/join ", " (map #(str "`" % "`") target-authorities))
                      "—")
                    (str/join "; " preconditions)
                    (str/join "; " deliverables)
                    exit-gate])]
        (.append sb (render-table ["Phase" "Target Authorities" "Preconditions" "Deliverables" "Exit Gate"] rows)))

      :non-goals
      (let [ng-ids (:non-goals spec-doc)]
        (doseq [ng-id ng-ids]
          (let [ng (get (:non-goals env) ng-id)]
            (.append sb (str "- **" (code-kw ng-id) "** — " (:statement ng) "\n"
                             "  - **Rationale:** " (:rationale ng) "\n"
                             (when (seq (:governed-invariants ng))
                               (str "  - **Governed invariants:** " (code-list (:governed-invariants ng)) "\n")))))))

      :decision-records
      (let [adr-ids (:decision-records spec-doc)]
        (doseq [[idx adr-id] (map-indexed vector adr-ids)]
          (let [adr (get (:decision-records env) adr-id)
                title (or (:title adr) (name adr-id))]
            (when (pos? idx) (.append sb "\n"))
            (.append sb (str "### ADR: " (code-kw adr-id) " — " title "\n\n"))
            (.append sb (str "- **Status:** `" (name (:status adr)) "`"
                             (when (:date adr) (str " · **Date:** " (:date adr)))
                             (when (:adr-key adr) (str " · **Canonical key:** `" (:adr-key adr) "`"))
                             (when (:superseded-by adr) (str " · **Superseded by:** " (code-kw (:superseded-by adr))))
                             "\n"))
            (when (seq (:governed-claims adr))
              (.append sb (str "- **Governed claims:** " (code-list (:governed-claims adr)) "\n")))
            (when (seq (:governed-invariants adr))
              (.append sb (str "- **Governed invariants:** " (code-list (:governed-invariants adr)) "\n")))
            (.append sb (str "\n**Context:** " (:context adr) "\n\n"))
            (.append sb (str "**Decision:** " (:decision adr) "\n\n"))
            (.append sb "**Consequences:**\n\n")
            (doseq [c (:consequences adr)]
              (.append sb (str "- " c "\n"))))))

      (throw (ex-info (str "unknown ontology projection kind: " kind) {:kind kind})))
    (str sb)))

(defn render-subsection [sub]
  (let [sb (StringBuilder.)]
    (.append sb (str "### " (:heading sub) "\n\n"))
    (when (:body sub)
      (.append sb (str (:body sub) "\n\n")))
    (when (seq (:bullets sub))
      (doseq [b (:bullets sub)]
        (.append sb (str "- " b "\n")))
      (.append sb "\n"))
    (when (seq (:numbered sub))
      (doseq [[i item] (map-indexed vector (:numbered sub))]
        (.append sb (str (inc i) ". " item "\n")))
      (.append sb "\n"))
    (when-let [tbl (:table sub)]
      (.append sb (render-table (:headers tbl) (:rows tbl)))
      (.append sb "\n"))
    (when-let [cb (:code-block sub)]
      (.append sb (str "```" (or (:lang cb) "") "\n" (:code cb) "\n```\n\n")))
    (when (:after-body sub)
      (.append sb (str (:after-body sub) "\n\n")))
    (str sb)))

(defn render-section [env spec-doc sec-id]
  (let [sec (get (:spec-sections env) sec-id)
        sb (StringBuilder.)]
    (.append sb (str "## " (:order sec) ". " (:heading sec) "\n\n"))
    (.append sb (str (:summary sec) "\n\n"))
    (when (seq (:normative-rules sec))
      (when (:rule-lead sec)
        (.append sb (str (:rule-lead sec) "\n\n")))
      (let [numbered? (= :numbered (or (:rule-style sec) :numbered))]
        (doseq [[i rule] (map-indexed vector (:normative-rules sec))]
          (.append sb (str (if numbered? (str (inc i) ". ") "- ") rule "\n"))))
      (.append sb "\n"))
    (doseq [tbl (:tables sec)]
      (when (:caption tbl) (.append sb (str (:caption tbl) "\n\n")))
      (.append sb (render-table (:headers tbl) (:rows tbl)))
      (.append sb "\n"))
    (if (= :before-subsections (:projections-position sec))
      (do
        (doseq [proj (:project-from-ontology sec)]
          (.append sb (render-ontology-projection env spec-doc proj))
          (.append sb "\n"))
        (doseq [sub (:subsections sec)]
          (.append sb (render-subsection sub))))
      (do
        (doseq [sub (:subsections sec)]
          (.append sb (render-subsection sub)))
        (doseq [proj (:project-from-ontology sec)]
          (.append sb (render-ontology-projection env spec-doc proj))
          (.append sb "\n"))))
    (when (seq (:references sec))
      (.append sb (str "_Verified ontology references:_ " (code-list (:references sec)) "\n\n")))
    (when (:footnote sec)
      (.append sb (str "_(" (:footnote sec) ")_\n\n")))
    (str/trimr (str sb))))

(defn generated-banner [source-path cid]
  (str "<!-- Generated from " source-path " (Ontology CID: " cid "); DO NOT EDIT BY HAND. -->"))

(defn render-spec-markdown [mod-res spec-id]
  (let [env (:env mod-res)
        spec-doc (get (:spec-documents env) spec-id)
        source-path (:path mod-res)
        cid (:cid mod-res)
        sb (StringBuilder.)]
    (.append sb (generated-banner source-path cid))
    (.append sb "\n")
    (.append sb (str "# " (:title spec-doc) "\n\n"))
    (.append sb (str "> Generated from canonical Kotoba S-form SSOT [`" source-path "`](../../" source-path ") "
                     "via projection `" (pr-str (or (:projection spec-doc) :kotoba/spec-markdown)) "` "
                     "(Ontology CID: `" cid "`). Do not edit by hand; regenerate via "
                     "`bb scripts/project-ontology-docs.bb generate`.\n\n"))
    (.append sb (str "Status: **" (or (:status-label spec-doc) (name (:status spec-doc))) "**"
                     (when (:scope spec-doc) (str " · Scope: **" (:scope spec-doc) "**"))
                     (when (:as-of spec-doc) (str " · As of: **" (:as-of spec-doc) "**"))
                     "  \n"
                     (when (:adr-key spec-doc) (str "Canonical key (`repo:path`): `" (:adr-key spec-doc) "`  \n"))
                     "Authority repository: `" (:authority spec-doc) "`\n\n"))
    (when (seq (:machine-artifacts spec-doc))
      (.append sb "Machine-checkable artifacts:\n\n")
      (doseq [{:keys [label path href extra-links]} (:machine-artifacts spec-doc)]
        (.append sb (str "- " label ": [`" path "`](" href ")"
                         (when (seq extra-links)
                           (str ", " (str/join ", " (map (fn [x] (str "[`" (:path x) "`](" (:href x) ")")) extra-links))))
                         "\n")))
      (.append sb "\n"))
    (when (seq (:module-cids env))
      (.append sb "Verified Ontology DAG-CBOR Closure:\n\n")
      (.append sb (render-table
                   ["Module Path" "Ontology Module" "DAG-CBOR Bytes" "Ontology CID (`:cid/ontology`)"]
                   (for [{:keys [path module bytes cid]} (:module-cids env)]
                     [(str "`" path "`") (str "`" module "`") (str bytes) (str "`" cid "`")])))
      (.append sb "\n"))
    (when (:intro spec-doc)
      (.append sb (str (:intro spec-doc) "\n\n")))
    (let [ordered-sections (->> (:sections spec-doc)
                                (map (fn [sid] [sid (get (:spec-sections env) sid)]))
                                (sort-by (fn [[_ s]] (:order s))))]
      (doseq [[sid _] ordered-sections]
        (.append sb "---\n\n")
        (.append sb (render-section env spec-doc sid))
        (.append sb "\n\n")))
    (str (str/trimr (str sb)) "\n")))

;; ============================================================================
;; 6. Drift Diffing & CLI Commands (generate / check)
;; ============================================================================

(defn diff-summary [^String expected ^String actual]
  (let [el (str/split-lines expected)
        al (str/split-lines actual)
        max-n (max (count el) (count al))
        diffs (keep (fn [i]
                      (let [e (nth el i ::eof)
                            a (nth al i ::eof)]
                        (when (not= e a)
                          {:line (inc i) :expected e :actual a})))
                    (range max-n))]
    {:expected-lines (count el)
     :actual-lines (count al)
     :diff-count (count diffs)
     :first-diffs (vec (take 5 diffs))}))

(defn project-one [spec-path]
  (let [seen (atom #{spec-path})
        res (load-module spec-path seen)]
    (if (= :reject (:verdict res))
      res
      (let [spec-docs (filter #(= 'spec-document (:head %))
                              (filter #(= spec-path (:source %)) (:ordered (:env res))))]
        (if (empty? spec-docs)
          {:verdict :reject :reason :oac/invalid-spec-document
           :detail (str spec-path ": contains no (spec-document ...) declaration")}
          {:verdict :accept
           :source spec-path
           :cid (:cid res)
           :outputs (mapv (fn [{:keys [id clauses]}]
                            {:spec-id id
                             :target-path (:target-path clauses)
                             :banner (generated-banner spec-path (:cid res))
                             :markdown (render-spec-markdown res id)})
                          spec-docs)})))))

(defn check-one [spec-path target-override]
  (let [proj (project-one spec-path)]
    (if (= :reject (:verdict proj))
      proj
      (let [results
            (for [{:keys [spec-id target-path banner markdown]} (:outputs proj)]
              (let [path (or target-override target-path)
                    f (io/file path)]
                (cond
                  (not (.exists f))
                  {:verdict :reject :reason :oac/generated-doc-drift
                   :spec-id spec-id :target path
                   :detail (str "generated Markdown target missing: " path)}

                  :else
                  (let [actual (slurp f)
                        first-line (first (str/split-lines actual))]
                    (cond
                      (not= first-line banner)
                      {:verdict :reject :reason :oac/generated-doc-drift
                       :spec-id spec-id :target path
                       :detail "generated banner missing or Ontology CID stale"
                       :expected-banner banner
                       :actual-first-line first-line}

                      (not= actual markdown)
                      {:verdict :reject :reason :oac/generated-doc-drift
                       :spec-id spec-id :target path
                       :detail "generated Markdown differs from canonical S-form projection (manual drift detected)"
                       :diff (diff-summary markdown actual)}

                      :else
                      {:verdict :accept
                       :spec-id spec-id
                       :source spec-path
                       :target path
                       :cid (:cid proj)
                       :bytes (count (.getBytes markdown "UTF-8"))})))))]
        (if-let [bad (first (filter #(= :reject (:verdict %)) results))]
          bad
          {:verdict :accept :source spec-path :cid (:cid proj) :targets (vec results)})))))

(defn generate-one [spec-path target-override]
  (let [proj (project-one spec-path)]
    (if (= :reject (:verdict proj))
      proj
      (let [written
            (for [{:keys [spec-id target-path markdown]} (:outputs proj)]
              (let [path (or target-override target-path)
                    f (io/file path)]
                (when-let [p (.getParentFile f)] (.mkdirs p))
                (spit f markdown)
                {:spec-id spec-id :target path :cid (:cid proj)
                 :bytes (count (.getBytes markdown "UTF-8"))}))]
        {:verdict :accept :source spec-path :cid (:cid proj) :written (vec written)}))))

(defn parse-args [args]
  (loop [cmd nil specs [] target nil rest-args args]
    (if (empty? rest-args)
      {:cmd (or cmd "check")
       :specs (if (seq specs) specs default-specs)
       :target target}
      (let [[a b & more] rest-args]
        (cond
          (= a "--spec") (recur cmd (conj specs b) target more)
          (= a "--target") (recur cmd specs b more)
          (nil? cmd) (recur a specs target (rest rest-args))
          :else (recur cmd specs target (rest rest-args)))))))

(let [{:keys [cmd specs target]} (parse-args *command-line-args*)]
  (case cmd
    "generate"
    (let [results (mapv #(generate-one % target) specs)
          failed (filter #(= :reject (:verdict %)) results)]
      (doseq [r results]
        (println (if (= :accept (:verdict r)) "GENERATED" "FAIL") (pr-str r)))
      (when (seq failed) (System/exit 1)))

    "check"
    (let [results (mapv #(check-one % target) specs)
          failed (filter #(= :reject (:verdict %)) results)]
      (doseq [r results]
        (println (if (= :accept (:verdict r)) "PASS" "FAIL") (pr-str r)))
      (when (seq failed) (System/exit 1)))

    (do
      (println "Usage: bb scripts/project-ontology-docs.bb <generate|check> [--spec PATH] [--target PATH]")
      (System/exit 2))))
