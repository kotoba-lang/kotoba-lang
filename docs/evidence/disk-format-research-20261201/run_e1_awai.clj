(ns run-e1-awai
  (:require [awai.fs.car :as car]
            [awai.fs.document :as doc]
            [cheshire.core :as json]
            [clojure.java.io :as io])
  (:import [java.security MessageDigest]))

(defn sha256-vec [bytes]
  (let [md (MessageDigest/getInstance "SHA-256")
        arr (byte-array (map unchecked-byte bytes))]
    (.update md arr)
    (mapv #(bit-and (int %) 0xff) (.digest md))))

(defn now-ms []
  (/ (double (System/nanoTime)) 1000000.0))

(defn stats [xs]
  (let [s (vec (sort xs))
        n (count s)
        med (if (odd? n) (nth s (quot n 2)) (/ (+ (nth s (dec (quot n 2))) (nth s (quot n 2))) 2.0))]
    {:median_ms (Double/parseDouble (format "%.3f" med))
     :min_ms (Double/parseDouble (format "%.3f" (first s)))
     :max_ms (Double/parseDouble (format "%.3f" (last s)))
     :runs (mapv #(Double/parseDouble (format "%.3f" %)) xs)}))

(defn bench-n [tmp-dir n]
  (let [json-str (slurp (io/file tmp-dir (str "corpus-" n ".json")))
        table (json/parse-string json-str)
        enc-times (atom [])
        dec-times (atom [])
        qry-times (atom [])
        encoded-bytes (atom nil)
        basis-val (atom nil)
        matched-count (atom 0)]
    (dotimes [_ 3]
      (let [t0 (now-ms)
            res (doc/encode (str "bench-table-" n) table sha256-vec)
            t1 (now-ms)]
        (swap! enc-times conj (- t1 t0))
        (reset! encoded-bytes (:bytes res))
        (reset! basis-val (:basis res))))
    (let [out-file (io/file tmp-dir (str "corpus-" n ".awai"))
          b-arr (byte-array (map unchecked-byte @encoded-bytes))]
      (with-open [os (io/output-stream out-file)]
        (.write os b-arr))
      (dotimes [_ 3]
        (let [raw-bytes (vec (map #(bit-and (int %) 0xff) (java.nio.file.Files/readAllBytes (.toPath out-file))))
              t0 (now-ms)
              dec-res (doc/decode raw-bytes sha256-vec)
              t1 (now-ms)
              rows (get-in dec-res [:table "rows"])
              hits (filterv #(and (= "sensor" (get % "category")) (true? (get % "active"))) rows)
              t2 (now-ms)]
          (swap! dec-times conj (- t1 t0))
          (swap! qry-times conj (- t2 t1))
          (reset! matched-count (count hits))))
      ;; Projection round-trip verification (CARv2 -> CSV -> table -> CARv2)
      (let [csv-text (doc/csv table)
            round-table (doc/table-from-csv (get table "columns") csv-text #(Long/parseLong %))
            re-enc (doc/encode (str "bench-table-" n) round-table sha256-vec)
            basis-equal (= @basis-val (:basis re-enc))
            mutated-table (assoc table "rows"
                                 (assoc (get table "rows") 0
                                        (assoc (first (get table "rows")) "name" "mutated-row-0")))
            mut-enc (doc/encode (str "bench-table-" n) mutated-table sha256-vec)
            basis-changed (not= @basis-val (:basis mut-enc))]
        (when-not (and basis-equal basis-changed)
          (throw (ex-info "projection round-trip assertion failed" {:n n :basis-equal basis-equal :basis-changed basis-changed})))
        {:n n
         :mode "awai.fs.document.v1"
         :bytes (count @encoded-bytes)
         :basis @basis-val
         :matched_count @matched-count
         :encode (stats @enc-times)
         :decode (stats @dec-times)
         :filter_query (stats @qry-times)
         :projection_roundtrip_cid_equal basis-equal
         :projection_mutation_cid_changed basis-changed}))))

(defn bench-10k-chunked [tmp-dir]
  (let [json-str (slurp (io/file tmp-dir "corpus-10000.json"))
        table (json/parse-string json-str)
        rows (get table "rows")
        columns (get table "columns")
        ;; Negative control: single v1 document must refuse >1000 rows
        neg-reason (try
                     (doc/encode "bench-table-10000" table sha256-vec)
                     "UNEXPECTED_SUCCESS"
                     (catch Exception e
                       (:reason (ex-data e))))
        _ (when-not (= "row bound" neg-reason)
            (throw (ex-info "negative control failed" {:reason neg-reason})))
        ;; Partition rows by category so chunked CARv2 manifest enables selective chunk pruning
        by-cat (group-by #(get % "category") rows)
        cats (vec (sort (keys by-cat)))
        enc-times (atom [])
        full-dec-times (atom [])
        sel-dec-times (atom [])
        car-bytes (atom nil)
        root-cid-str (atom nil)
        full-matched (atom 0)
        sel-matched (atom 0)]
    (dotimes [_ 3]
      (let [t0 (now-ms)
            chunk-recs (mapv (fn [cat]
                               (let [sub-rows (vec (get by-cat cat))
                                     b (car/cbor-encode {"columns" columns "rows" sub-rows})
                                     c (car/cid-bytes car/codec-dag-cbor (sha256-vec b))]
                                 {:cat cat :cid c :bytes b :count (count sub-rows)}))
                             cats)
            manifest-val {"format" "awai.chunked-table.bench"
                          "version" 1
                          "columns" columns
                          "chunks" (mapv (fn [{:keys [cat cid count]}]
                                           {"category" cat "count" count "link" {:tag 42 :bytes cid}})
                                         chunk-recs)}
            manifest-bytes (car/cbor-encode manifest-val)
            manifest-cid (car/cid-bytes car/codec-dag-cbor (sha256-vec manifest-bytes))
            blocks (into [{:cid manifest-cid :bytes manifest-bytes}]
                         (map (fn [{:keys [cid bytes]}] {:cid cid :bytes bytes}) chunk-recs))
            packed (car/carv2-encode {:roots [manifest-cid] :blocks blocks :index? true})
            t1 (now-ms)]
        (swap! enc-times conj (- t1 t0))
        (reset! car-bytes packed)
        (reset! root-cid-str (car/cid-str manifest-cid))))
    (let [out-file (io/file tmp-dir "corpus-10000.chunked.carv2")
          b-arr (byte-array (map unchecked-byte @car-bytes))]
      (with-open [os (io/output-stream out-file)]
        (.write os b-arr))
      (dotimes [_ 3]
        (let [raw-bytes (vec (map #(bit-and (int %) 0xff) (java.nio.file.Files/readAllBytes (.toPath out-file))))
              t0 (now-ms)
              dec (car/carv2-decode raw-bytes)
              store (into {} (map (juxt :cid :bytes) (:blocks dec)))
              _ (doseq [{:keys [cid bytes]} (:blocks dec)]
                  (when (not= cid (car/cid-bytes car/codec-dag-cbor (sha256-vec bytes)))
                    (throw (ex-info "CID mismatch" {}))))
              [manifest _] (car/cbor-decode (get store (first (:roots dec))) 0)
              all-hits (reduce (fn [acc ch]
                                 (let [lcid (get-in ch ["link" :bytes])
                                       [chunk _] (car/cbor-decode (get store lcid) 0)
                                       hits (filterv #(and (= "sensor" (get % "category")) (true? (get % "active")))
                                                     (get chunk "rows"))]
                                   (+ acc (count hits))))
                               0 (get manifest "chunks"))
              t1 (now-ms)
              ;; Selective 1-chunk read using CARv2 MultihashIndexSorted offset lookup
              t2 (now-ms)
              [data-off _] (car/decode-u64-le raw-bytes 27)
              [data-sz _] (car/decode-u64-le raw-bytes 35)
              [idx-off _] (car/decode-u64-le raw-bytes 43)
              dec-idx (car/carv2-decode raw-bytes)
              root-cid (first (:roots dec-idx))
              root-off (get (:index dec-idx) (:digest (car/parse-cid root-cid)))
              _ (when (nil? root-off) (throw (ex-info "missing root in CARv2 index" {})))
              read-block-at (fn [payload-off]
                              (let [abs (+ data-off payload-off)
                                    [slen so] (car/decode-uvarint raw-bytes abs)
                                    {:keys [next-offset]} (car/parse-cid raw-bytes so)
                                    cvec (vec (subvec raw-bytes so next-offset))
                                    bvec (vec (subvec raw-bytes next-offset (+ so slen)))]
                                (when (not= cvec (car/cid-bytes car/codec-dag-cbor (sha256-vec bvec)))
                                  (throw (ex-info "selective CID mismatch" {})))
                                (first (car/cbor-decode bvec 0))))
              m2 (read-block-at root-off)
              sensor-entry (first (filter #(= "sensor" (get % "category")) (get m2 "chunks")))
              scid (get-in sensor-entry ["link" :bytes])
              soff (get (:index dec-idx) (:digest (car/parse-cid scid)))
              schunk (read-block-at soff)
              shits (filterv #(true? (get % "active")) (get schunk "rows"))
              t3 (now-ms)]
          (swap! full-dec-times conj (- t1 t0))
          (swap! sel-dec-times conj (- t3 t2))
          (reset! full-matched all-hits)
          (reset! sel-matched (count shits))))
      (when (not= @full-matched @sel-matched)
        (throw (ex-info "selective count mismatch" {:full @full-matched :sel @sel-matched})))
      {:n 10000
       :mode "awai.fs.car.v2-indexed-chunked"
       :single_doc_negative_control {:refused true :reason neg-reason}
       :bytes (count @car-bytes)
       :chunk_count (count cats)
       :root_cid @root-cid-str
       :matched_count @full-matched
       :encode (stats @enc-times)
       :full_decode_and_filter (stats @full-dec-times)
       :selective_1chunk_indexed_query (stats @sel-dec-times)})))

(let [tmp-dir (first *command-line-args*)
      res {:results [(bench-n tmp-dir 100)
                     (bench-n tmp-dir 1000)
                     (bench-10k-chunked tmp-dir)]}]
  (println (json/generate-string res {:pretty true})))
