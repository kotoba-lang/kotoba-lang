#!/usr/bin/env bb
;; Additive Inc/RIPO Ontology-as-Code profile checker (kotoba/oac-inc-ripo/v1).
;;
;; Hosted tooling (Babashka). This module reuses the v1 OaC checker for L0/L1
;; module loading and referential integrity, then applies the Inc/RIPO profile
;; invariants fail-closed. It does not modify v1 fixtures or v1 schema semantics.
;;
;; Usage: bb scripts/check-ontology-as-code-inc-ripo.bb check

(ns check-ontology-as-code-inc-ripo
  (:require [clojure.edn :as edn]
            [clojure.string :as str])
  (:import [java.io ByteArrayOutputStream PushbackReader StringReader]
           [java.security MessageDigest]))

(def inc-conf-dir "lang/ontology-as-code-inc-ripo-conformance")
(defn inc-conf-path [& xs] (str/join "/" (cons inc-conf-dir xs)))

(def profile "kotoba/oac-inc-ripo/v1")
(def profile-path "lang/ontology-as-code-inc-ripo.kotoba")
(def spec-path "lang/specs/ontology-as-code-inc-ripo.kotoba")
(def manifest-path "lang/ontology-as-code-inc-ripo-conformance/manifest.kotoba")
(def signs #{:neg :zero :pos -1 0 1})
(def info-views #{:formal :realized :meaningful})
(def boundary-kinds #{:body :perceived-self :compute :responsibility :authority})
(def identity-facets #{:content-cid :bisimulation :continuity-policy})
(def verification-statuses #{:proven :assumed :unproven :false})
(def action-modes #{:validate-only :validate-and-execute :return-edits :scenario :replay :simulate})
(def descent-statuses #{:exact :lossy :unproven})
(def reflection-statuses #{:proven :evidence-backed :unproven})
(def required-losses #{"sign-and-multiplicity-flattening"
                        "ternary-resonance-to-single-action"
                        "dag-branch-collapse"
                        "non-reflection"})
(def allowed-heads
  '#{datatype interface class property relation qualification-state
     forbidden-claim claim evidence-locator instance invariant
     action ruleset projection
     spec-document spec-section decision-record non-goal migration-phase})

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
(defn cid-of [^bytes block] (str "b" (base32 (byte-array (concat dag-cbor-cid-prefix (sha256 block))))))
(defn valid-cidv1-base32? [s]
  (boolean (and (string? s) (>= (count s) 50) (re-matches #"b[a-z2-7]+" s))))
(defn cid->bytes [^String cid]
  (when-not (valid-cidv1-base32? cid) (throw (ex-info "invalid CIDv1 base32" {:reason :cid/invalid :cid cid})))
  (unbase32 (subs cid 1)))
(defn- head [^ByteArrayOutputStream out major n]
  (let [m (bit-shift-left major 5)]
    (cond
      (< n 24) (.write out (int (+ m n)))
      (< n 0x100) (do (.write out (int (+ m 24))) (.write out (int n)))
      (< n 0x10000) (do (.write out (int (+ m 25))) (doseq [s [8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff)))))
      (< n 0x100000000) (do (.write out (int (+ m 26))) (doseq [s [24 16 8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff)))))
      :else (do (.write out (int (+ m 27))) (doseq [s [56 48 40 32 24 16 8 0]] (.write out (int (bit-and (bit-shift-right n s) 0xff))))))))
(defn- utf8 ^bytes [^String s] (.getBytes s "UTF-8"))
(defn- key-order [a b]
  (let [ba (utf8 a) bb (utf8 b)]
    (if (not= (alength ba) (alength bb)) (compare (alength ba) (alength bb))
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
    (link-node? v) (let [cb (cid->bytes (get v "/"))] (.write out 0xd8) (.write out 42)
                     (head out 2 (inc (alength cb))) (.write out 0) (.write out cb 0 (alength cb)))
    (map? v) (let [ks (keys v)] (when-not (every? string? ks) (throw (ex-info "DAG-CBOR map keys must be strings" {:keys ks})))
               (head out 5 (count v)) (doseq [k (sort key-order ks)] (enc out k) (enc out (get v k))))
    (sequential? v) (do (head out 4 (count v)) (doseq [x v] (enc out x)))
    :else (throw (ex-info "unsupported IPLD value" {:value v :type (type v)}))))
(defn encode-dag-cbor ^bytes [v]
  (let [o (ByteArrayOutputStream.)] (enc o v) (.toByteArray o)))
(defn- unsigned-bytes-cmp [^bytes a ^bytes b]
  (let [na (alength a) nb (alength b) m (min na nb)]
    (loop [i 0] (if (= i m) (compare na nb) (let [va (bit-and (aget a i) 0xff) vb (bit-and (aget b i) 0xff)]
                                               (if (not= va vb) (compare va vb) (recur (inc i))))))))
(defn form->ipld [x]
  (cond
    (nil? x) nil (boolean? x) x (integer? x) x (string? x) x
    (float? x) (let [bits (Double/doubleToRawLongBits (double x)) bs (byte-array (for [s [56 48 40 32 24 16 8 0]] (unchecked-byte (bit-and (unsigned-bit-shift-right bits s) 0xff))))] {"f64" bs})
    (symbol? x) {"sym" (if (namespace x) (str (namespace x) "/" (name x)) (name x))}
    (keyword? x) {"kw" (if (namespace x) (str (namespace x) "/" (name x)) (name x))}
    (list? x) (if (and (= 2 (count x)) (= 'ref (first x)) (string? (second x)) (valid-cidv1-base32? (second x))) {"/" (second x)} (mapv form->ipld x))
    (vector? x) {"vec" (mapv form->ipld x)}
    (set? x) (let [items (map (fn [el] (let [ir (form->ipld el)] [(encode-dag-cbor ir) ir])) x)] {"set" (mapv second (sort (fn [[ba _] [bb _]] (unsigned-bytes-cmp ba bb)) items))})
    (map? x) (let [entries (map (fn [[k v]] (let [kr (form->ipld k) vr (form->ipld v)] [(encode-dag-cbor kr) [kr vr]])) x)] {"map" (mapv second (sort (fn [[ba _] [bb _]] (unsigned-bytes-cmp ba bb)) entries))})
    :else (throw (ex-info "form outside pure-form.ipldsch" {:reason :oac/non-pure-form-syntax :value x}))))
(def refused-single-chars #{\' \` \~ \@ \^ \\})
(defn scan-pure-form-syntax [^String src]
  (let [n (count src)]
    (loop [i 0 in-str false esc false in-comment false]
      (if (>= i n) (if in-str {:error :oac/non-pure-form-syntax :detail "unterminated string"} nil)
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
            (contains? refused-single-chars c) {:error :oac/non-pure-form-syntax :detail (str "refused token '" c "' at offset " i)}
            (= c \#) (let [nxt (when (< (inc i) n) (.charAt src (inc i)))]
                        (if (= nxt \{) (recur (+ i 2) false false false)
                          {:error :oac/non-pure-form-syntax :detail (str "refused dispatch '#" (or nxt "<eof>") "' at offset " i)}))
            :else (recur (inc i) false false false)))))))
(defn read-pure-forms [^String src]
  (if-let [err (scan-pure-form-syntax src)] {:verdict :reject :reason (:error err) :detail (:detail err)}
    (try
      (let [rdr (PushbackReader. (StringReader. src))]
        (loop [forms []]
          (let [f (edn/read {:eof ::eof :default (fn [tag _] (throw (ex-info "tagged literal refused" {:reason :oac/non-pure-form-syntax :tag tag})))} rdr)]
            (cond (= f ::eof) {:verdict :ok :forms forms}
                  (nil? f) {:verdict :reject :reason :oac/non-pure-form-syntax :detail "bare top-level nil is refused"}
                  :else (recur (conj forms f))))))
      (catch Exception e {:verdict :reject :reason (or (:reason (ex-data e)) :oac/non-pure-form-syntax) :detail (.getMessage e)}))))
(defn clause-map [clauses]
  (reduce (fn [acc item] (if (and (list? item) (= 2 (count item)) (keyword? (first item))) (assoc acc (first item) (second item)) acc)) {} clauses))
(defn split-header-and-decls [body]
  (let [header (take-while #(and (list? %) (keyword? (first %))) body) decls (drop-while #(and (list? %) (keyword? (first %))) body)] [(clause-map header) (vec decls)]))
(defn string?* [x] (and (string? x) (not (str/blank? x))))
(defn vec-or-set? [x] (or (vector? x) (set? x)))
(defn reject [reason detail] {:verdict :reject :reason reason :detail detail})
(defn endpoint-check [m]
  (cond
    (not (and (string?* (:i m)) (keyword? (:role m)))) (reject :inc-ripo/invalid-endpoint "Endpoint requires non-empty :i and keyword :role")
    (not (contains? signs (:sign m))) (reject :inc-ripo/invalid-endpoint-sign (str "Endpoint has invalid :sign " (pr-str (:sign m))))
    (not (and (integer? (:mult m)) (>= (:mult m) 1))) (reject :inc-ripo/invalid-endpoint-mult (str "Endpoint requires integer :mult >= 1, got " (pr-str (:mult m))))
    :else nil))
(defn boundary-check [m]
  (let [owner (:owner m) eps (:endpoints m)
        bad-ep (when (vec-or-set? eps)
                 (first (keep #(if (map? %) (endpoint-check %) (reject :inc-ripo/invalid-endpoint "Boundary endpoint must be an inline endpoint map")) eps)))
        self? (and (vec-or-set? eps) (some #(= owner (:i %)) eps))]
    (cond
      (not (string?* owner)) (reject :inc-ripo/invalid-boundary "Boundary requires non-empty :owner")
      (not (vec-or-set? eps)) (reject :inc-ripo/invalid-boundary "Boundary requires vector/set :endpoints")
      bad-ep bad-ep
      self? (reject :inc-ripo/boundary-self-reference (str "Boundary owner " owner " directly references itself"))
      (not (contains? boundary-kinds (:kind m))) (reject :inc-ripo/invalid-boundary (str "Boundary has invalid :kind " (pr-str (:kind m))))
      :else nil)))
(defn info-view-check [m]
  (let [tags (:tags m)]
    (if (and (vec-or-set? tags) (seq tags) (every? #(contains? info-views %) tags)) nil
      (reject :inc-ripo/invalid-information-view (str "InformationView requires non-empty tags from formal/realized/meaningful, got " (pr-str tags))))))
(defn boundary-kind-check [m]
  (let [tag (:tag m) parent (:parent m) auth (:authority-source m)]
    (cond
      (not (contains? boundary-kinds tag)) (reject :inc-ripo/invalid-boundary-kind (str "BoundaryKind has invalid :tag " (pr-str tag)))
      (and (contains? #{:perceived-self :body} parent) (= :authority tag) (not= :host-grant-intersection auth)) (reject :inc-ripo/boundary-escalation (str "BoundaryKind " tag " cannot implicitly escalate from " parent))
      (and (= :authority tag) (not= :host-grant-intersection auth)) (reject :inc-ripo/boundary-escalation (str "Authority boundary requires :host-grant-intersection, got " (pr-str auth)))
      :else nil)))
(defn identity-check [m]
  (let [tag (:tag m) stated (:identity-kind m) conflict (:conflates-with m)]
    (cond
      (not (contains? identity-facets tag)) (reject :inc-ripo/identity-conflation (str "IdentityFacet requires one of content-cid/bisimulation/continuity-policy, got " (pr-str tag)))
      (and (some? stated) (not= tag stated)) (reject :inc-ripo/identity-conflation (str "IdentityFacet " tag " must not be conflated with " (pr-str stated)))
      (and (some? conflict) (not= tag conflict)) (reject :inc-ripo/identity-conflation (str "IdentityFacet " tag " must not be conflated with " (pr-str conflict)))
      :else nil)))
(defn consent-check [m]
  (if (and (string?* (:consent-scope m)) (true? (:refusal-supported m))) nil
    (reject :inc-ripo/missing-consent-refusal "ConsentAndRefusal requires non-empty :consent-scope and :refusal-supported true")))
(defn resonance-check [m]
  (let [inputs (:inputs m) modes (:modes m) laws (:laws m) required #{:associativity :symmetry :unit-mode}]
    (cond
      (not (and (vector? inputs) (= 2 (count inputs)) (every? string?* inputs))) (reject :inc-ripo/invalid-resonance "Resonance requires ordered :inputs [i j]")
      (not (and (vec-or-set? modes) (seq modes) (every? string?* modes))) (reject :inc-ripo/invalid-resonance "Resonance requires non-empty :modes k values")
      (not (and (map? laws) (= required (set (keys laws))))) (reject :inc-ripo/resonance-status-missing "Resonance :laws must explicitly contain :associativity, :symmetry, and :unit-mode")
      (some #(not (contains? verification-statuses (get laws %))) required) (reject :inc-ripo/invalid-resonance-status (str "Resonance law status invalid: " (pr-str laws)))
      (and (some? (:selected-mode m)) (not (some #{(:selected-mode m)} modes))) (reject :inc-ripo/invalid-resonance "Resonance :selected-mode must be one of :modes")
      :else nil)))
(defn selected-mode-check [m]
  (if (and (keyword? (:space m)) (string?* (:witnessed-choice m))) nil
    (reject :inc-ripo/invalid-selected-mode "SelectedMode requires keyword :space and non-empty :witnessed-choice")))
(defn action-check [m]
  (let [eff (:effect-row m) caps (:capabilities m) modes (:modes m) stages (:incidence-stages m)]
    (cond
      (not (keyword? (:resonance m))) (reject :inc-ripo/action-authority-violation "IncAction requires :resonance link")
      (not (string?* (:witnessed-choice m))) (reject :inc-ripo/action-authority-violation "IncAction requires non-empty :witnessed-choice")
      (not (and (set? eff) (seq eff))) (reject :inc-ripo/action-authority-violation "IncAction requires non-empty :effect-row")
      (not (and (set? caps) (seq caps))) (reject :inc-ripo/action-authority-violation "IncAction requires non-empty :capabilities")
      (not (and (set? modes) (seq modes) (every? #(contains? action-modes %) modes))) (reject :inc-ripo/action-authority-violation "IncAction :modes must contain valid profile action modes")
      (and (contains? modes :validate-and-execute) (not (contains? modes :validate-only))) (reject :inc-ripo/action-authority-violation "IncAction supporting validate-and-execute must also support validate-only")
      (not (and (= :host-grant-intersection (:authority-source m)) (true? (:receipt-required m)))) (reject :inc-ripo/action-authority-violation "IncAction requires :authority-source :host-grant-intersection and :receipt-required true")
      (not= [:proposal :approval :enactment] (vec stages)) (reject :inc-ripo/action-authority-violation "IncAction requires immutable :incidence-stages [:proposal :approval :enactment]")
      :else nil)))
(defn security-check [m]
  (let [kind (:class m)]
    (case kind
      :confidentiality-gate (if (and (keyword? (:entry m)) (string?* (:time-window m)) (string?* (:scope m)) (string?* (:audit m)) (string?* (:expiry m)) (keyword? (:revocation m))) nil (reject :inc-ripo/security-contract-incomplete "ConfidentialityGate requires entry, time-window, scope, audit, expiry, and revocation"))
      :containment-scope (cond (not (keyword? (:capability m))) (reject :inc-ripo/security-contract-incomplete "ContainmentScope must target a capability, not a human being") (or (contains? m :human-classification) (contains? m :permanent-classification)) (reject :inc-ripo/human-classification-forbidden "ContainmentScope must never permanently classify the human being") (not (and (keyword? (:isolation m)) (= :immediate (:revocation m)))) (reject :inc-ripo/security-contract-incomplete "ContainmentScope requires isolation and immediate revocation") :else nil)
      :delegation-attenuation (cond (not (and (string?* (:chain m)) (true? (:attenuates m)) (string?* (:expiry m)) (= :instant (:revocation m)) (= :five-way (:grant-intersection m)))) (reject :inc-ripo/security-contract-incomplete "DelegationAttenuation requires chain, attenuation, expiry, instant revocation, and five-way grant intersection") (true? (:widens-authority m)) (reject :inc-ripo/delegation-widens-authority "DelegationAttenuation must not widen authority") :else nil)
      :opaque-dependency (if (and (keyword? (:dependency-kind m)) (true? (:disclosed m))) nil (reject :inc-ripo/opaque-dependency-undisclosed "OpaqueDependency requires :dependency-kind and :disclosed true"))
      :repentance-transition (if (and (true? (:history-preserved m)) (true? (:obligations-preserved m)) (string?* (:new-epoch m)) (= 0 (:starting-trust m))) nil (reject :inc-ripo/repentance-invalid "RepentanceTransition requires preserved history/obligations, new epoch, and starting trust 0"))
      nil)))
(defn handler-check [m]
  (if (and (contains? action-modes (:action-mode m)) (keyword? (:input m)) (keyword? (:output m)) (contains? #{nil :unchanged :append :forked} (:world-policy m))) nil
    (reject :inc-ripo/invalid-handler "HandlerProfile requires valid action-mode, input, output, and world-policy")))
(defn action-mode-check [m]
  (if (contains? action-modes (:tag m)) nil (reject :inc-ripo/invalid-action-mode (str "ActionMode has invalid :tag " (pr-str (:tag m))))))
(defn quotient-check [m]
  (let [status (:descent-status m) congruence (:congruence-status m) lost (:lost-distinctions m)]
    (cond
      (not (string?* (:equivalence m))) (reject :inc-ripo/invalid-quotient "QuotientDescent requires non-empty :equivalence")
      (not (contains? descent-statuses status)) (reject :inc-ripo/invalid-quotient (str "QuotientDescent invalid :descent-status " (pr-str status)))
      (not (contains? verification-statuses congruence)) (reject :inc-ripo/invalid-quotient (str "QuotientDescent invalid :congruence-status " (pr-str congruence)))
      (not (vector? lost)) (reject :inc-ripo/invalid-quotient "QuotientDescent requires structured vector :lost-distinctions")
      (and (= :exact status) (not= :proven congruence)) (reject :inc-ripo/quotient-exact-without-congruence "Exact quotient descent requires QuotientResonanceCongruent :proven")
      (and (= :exact status) (seq lost)) (reject :inc-ripo/quotient-exact-without-congruence "Exact quotient descent cannot declare lost distinctions")
      (and (not= :exact status) (empty? lost)) (reject :inc-ripo/invalid-quotient "Lossy or unproven quotient must declare non-empty :lost-distinctions")
      :else nil)))
(defn translation-check [m]
  (let [reflects (:reflects m) status (:reflection-status m) ev (:evidence m)]
    (cond
      (not (and (vector? (:preserves m)) (seq (:preserves m)) (every? string?* (:preserves m)))) (reject :inc-ripo/invalid-translation "TranslationContract requires non-empty :preserves")
      (not (vector? (:may-add m))) (reject :inc-ripo/invalid-translation "TranslationContract requires vector :may-add")
      (not (vector? reflects)) (reject :inc-ripo/invalid-translation "TranslationContract requires vector :reflects")
      (not (contains? reflection-statuses status)) (reject :inc-ripo/invalid-translation (str "TranslationContract invalid :reflection-status " (pr-str status)))
      (and (seq reflects) (not (and (contains? #{:proven :evidence-backed} status) (string?* ev)))) (reject :inc-ripo/reflection-without-evidence "Claiming :reflects requires :proven/:evidence-backed status and non-empty evidence")
      :else nil)))
(defn lineage-check [m]
  (if (and (string?* (:node m)) (vector? (:parents m)) (true? (:branch-preserving m))) nil
    (reject :inc-ripo/lineage-branch-collapse "LineageDAG requires node, vector parents, and :branch-preserving true")))
(defn projection-check [m]
  (let [ld (:loss-declaration m) lost (:lost-distinctions m)]
    (if (and (vector? ld) (every? string?* ld) (vector? lost)
             (every? #(contains? (set lost) %) required-losses)) nil
      (reject :inc-ripo/projection-loss-undeclared (str "Projection requires vector :loss-declaration and all four required :lost-distinctions, got " (pr-str lost))))))
(defn instance-check [cls im]
  (case (name cls)
    "Endpoint" (endpoint-check im)
    "Boundary" (boundary-check im)
    "InformationView" (info-view-check im)
    "BoundaryKind" (boundary-kind-check im)
    "IdentityFacet" (identity-check im)
    "ConsentAndRefusal" (consent-check im)
    "Resonance" (resonance-check im)
    "SelectedMode" (selected-mode-check im)
    "ConfidentialityGate" (security-check (assoc im :class :confidentiality-gate))
    "ContainmentScope" (security-check (assoc im :class :containment-scope))
    "DelegationAttenuation" (security-check (assoc im :class :delegation-attenuation))
    "OpaqueDependency" (security-check (assoc im :class :opaque-dependency))
    "RepentanceTransition" (security-check (assoc im :class :repentance-transition))
    "HandlerProfile" (handler-check im)
    "ActionMode" (action-mode-check im)
    "QuotientDescent" (quotient-check im)
    "TranslationContract" (translation-check im)
    "LineageDAG" (lineage-check im)
    nil))

(def failures (atom []))
(defn report! [ok? label & [detail]]
  (println (if ok? "PASS" "FAIL") label (if detail (pr-str detail) ""))
  (when-not ok? (swap! failures conj label)))

(defn read-module [path]
  (let [parsed (read-pure-forms (slurp path))]
    (if (= :reject (:verdict parsed)) parsed
      (let [root (first (:forms parsed)) _ (when-not (and (list? root) (= 'ontology (first root))) (throw (ex-info "bad ontology" {:path path})))
            [hdr decls] (split-header-and-decls (drop 2 root))]
        {:verdict :accept :path path :module (second root) :header hdr :decls decls
         :cid (cid-of (encode-dag-cbor (form->ipld root)))
         :imports-ok? (and (vector? (:imports hdr))
                           (some #{"lang/ontology-as-code.kotoba"} (:imports hdr))
                           (every? #(and (string? %) (.exists (java.io.File. ^String %))) (:imports hdr)))
         :profile? (= profile (:schema-version hdr))}))))

(defn local-profile? [r]
  (and (= :accept (:verdict r)) (:profile? r)
       (or (= profile (:profile (:header r))) (= profile (:schema-version (:header r))))))

(defn load-declared-names [path]
  (let [r (read-module path) ds (:decls r)]
    (if (= :accept (:verdict r))
      (set (map second ds))
      #{})))

(defn validate-profile-module [path]
  (let [r (read-module path)]
    (if (not= :accept (:verdict r)) r
      (let [ds (:decls r)
            invs (set (map second (filter #(and (list? %) (= 'invariant (first %))) ds)))
            bad-head (first (remove #(contains? allowed-heads (first %)) ds))
            has-check (some #(and (= 'ruleset (first %)) (= :inc-ripo/standard-checks-v1 (second %))) ds)
            has-projection (some #(and (= 'projection (first %)) (let [lost (set (:lost-distinctions (clause-map (drop 2 %))))] (every? lost required-losses))) ds)
            known-props (set (concat (load-declared-names profile-path)
                                     (load-declared-names "lang/ontology-as-code.kotoba")
                                     (load-declared-names "lang/ontology-as-code-docs.kotoba")))
            known-classes (set (concat (load-declared-names profile-path)
                                       (load-declared-names "lang/ontology-as-code.kotoba")
                                       (load-declared-names "lang/ontology-as-code-docs.kotoba")
                                       (map second (filter #(and (list? %) (= 'class (first %))) ds))))
            bad (first (keep (fn [d]
                              (let [h (first d) id (second d) m (clause-map (drop 2 d))]
                                (cond
                                  (= h 'class) (let [expected (set (:required m)) missing (remove known-props expected)] (when (seq missing) (reject :inc-ripo/profile-schema-invalid (str "class " id " references unknown required properties " (pr-str missing)))))
                                  (= h 'instance) (if-not (contains? known-classes (second d))
                                                    (reject :oac/dangling-reference (str "instance " (nth d 2) " unknown class " (second d)))
                                                    (instance-check (second d) (clause-map (drop 3 d))))
                                  (= h 'action) (action-check m)
                                  (= h 'projection) (or (let [bad-src (first (remove known-classes (:source-classes m)))]
                                                          (when bad-src (reject :oac/dangling-reference (str "projection " id " unknown source class " bad-src))))
                                                        (projection-check m))
                                  :else nil))) ds))]
        (cond (not (:imports-ok? r)) (reject :oac/dangling-reference (str "missing core or imported module for " path))
              bad-head (reject :oac/unknown-declaration-head (str "unrecognized declaration head: " bad-head))
              bad bad
              (and (= path profile-path) (not (every? invs [:inc-ripo/boundary-no-implicit-escalation :inc-ripo/identity-facets-separate :inc-ripo/quotient-exact-needs-proven :inc-ripo/reflection-needs-evidence]))) (reject :inc-ripo/profile-schema-invalid "profile requires standard boundary/identity/descent/reflection invariants")
              (and (= path profile-path) (not (boolean has-check))) (reject :inc-ripo/profile-schema-invalid "profile vocabulary requires ruleset :inc-ripo/standard-checks-v1")
              (and (= path profile-path) (not (boolean has-projection))) (reject :inc-ripo/profile-schema-invalid "profile vocabulary requires loss-declared projection contract")
              :else (assoc r :profile? true))))))

(defn run-check []
  (let [pr (validate-profile-module profile-path) sr (validate-profile-module spec-path)]
    (report! (and (= :accept (:verdict pr)) (:profile? pr)) "inc-ripo profile vocabulary validates" (select-keys pr [:verdict :cid :reason :detail]))
    (report! (and (= :accept (:verdict sr)) (:profile? sr) (= :proposed (:status (:header sr)))) "inc-ripo spec SSOT validates and remains :proposed" (select-keys sr [:verdict :cid :reason :detail]))
    (let [mres (read-pure-forms (slurp manifest-path))
          root (first (:forms mres)) m (clause-map (drop 2 root))
          cases (mapv (fn [c] (assoc (clause-map (drop 2 c)) :id (second c))) (:cases m))]
      (report! (and (= :ok (:verdict mres)) (= 'oac-inc-ripo-conformance-manifest (first root)))
               "inc-ripo manifest is pure S-form" {:cases (count cases)})
      (doseq [{:keys [id kind expected-reason file]} cases]
        (let [fpath (if (str/starts-with? file "lang/") file (inc-conf-path file))
              r (read-module fpath)
            r (if (and (= :accept (:verdict r)) (or (:profile? r) (some #(= 'projection (first %)) (:decls r)))) (validate-profile-module fpath) r)
            projection-case? (and (str/includes? (name id) "projection") (= kind :reject))
            r (if projection-case?
                (let [decl (first (filter #(and (list? %) (= 'projection (first %))) (:decls r)))
                      check (when decl (projection-check (clause-map (drop 2 decl))))]
                  (or check (when (= :reject (:verdict r)) r)))
                r)]
          (if (= kind :accept)
            (report! (and (= :accept (:verdict r)) (:profile? r)) (str "case " id " accept") (select-keys r [:verdict :cid :reason :detail]))
            (report! (and (= :reject (:verdict r)) (= expected-reason (:reason r))) (str "case " id " reject " expected-reason) (select-keys r [:verdict :reason :detail]))))))
    (println)
    (if (seq @failures) (do (println (count @failures) "FAILED") (System/exit 1)) (println "INC-RIPO ALL PASS"))))

(let [[cmd] *command-line-args*]
  (case (or cmd "check") "check" (run-check) (do (println "Usage: bb scripts/check-ontology-as-code-inc-ripo.bb check") (System/exit 2))))
