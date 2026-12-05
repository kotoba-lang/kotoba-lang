;; One-shot reference driver. Uses the pinned Otehon storage API.
(require '[babashka.fs :as fs]
         '[cheshire.core :as json]
         '[clojure.java.io :as io]
         '[otehon.pack-store :as pack]
         '[otehon.storage :as store])
(import '[java.security MessageDigest]
        '[java.util Arrays HexFormat])

(defn sha [] (MessageDigest/getInstance "SHA-256"))
(defn hex [bytes] (.formatHex (HexFormat/of) bytes))
(defn ms [start] (/ (- (System/nanoTime) start) 1e6))
(defn samples [n f]
  (let [times (vec (repeatedly n #(let [start (System/nanoTime)] (f) (ms start))))]
    {:samples_ms times :median_ms (nth (sort times) (quot n 2))}))

(defn content [i]
  (let [line (format "dependency record pkg%04d/f%06d.txt\n" (quot i 500) i)]
    (Arrays/copyOf (.getBytes (apply str (repeat 40 line)) "UTF-8") 1024)))

(defn folder-content [indices]
  (let [data (byte-array (* 1024 (count indices)))]
    (doseq [[j i] (map-indexed vector indices)]
      (System/arraycopy (content i) 0 data (* 1024 j) 1024))
    data))

(defn hash-expected [ids]
  (let [digest (sha)]
    (doseq [i ids] (.update digest (content i)))
    (hex (.digest digest))))

(let [[root count-str samples-str selected-file] *command-line-args*
      n (parse-long count-str)
      repeats (parse-long samples-str)
      ids (range n)
      groups (mapv vec (partition-all 500 ids))
      folders (mapv #(str (fs/path root (format "pkg%04d" %))) (range (count groups)))
      selected (with-open [reader (io/reader selected-file)]
                 (mapv parse-long (line-seq reader)))
      expected (hash-expected ids)
      expected-selected (hash-expected selected)
      batches (->> (map-indexed vector selected)
                   (group-by (fn [[_ i]] (quot i 500)))
                   (sort-by key)
                   (mapv (fn [[folder members]]
                           (let [slots (mapv (fn [[position i]] [position (mod i 500)]) members)
                                 first-slot (apply min (map second slots))
                                 last-slot (apply max (map second slots))]
                             {:folder folder :slots slots :first-slot first-slot :last-slot last-slot}))))
      _ (when (fs/exists? root) (throw (ex-info "output already exists" {:root root})))
      create (samples 1 (fn []
                          (fs/create-dir root)
                          (doseq [[folder group] (map vector folders groups)]
                            (store/init! folder)
                            (pack/put-data! folder "data" (folder-content group)))))
      start (System/nanoTime)
      handles (mapv pack/recover folders)
      recover {:samples_ms [(ms start)]}
      full-read (fn []
                  (let [digest (sha)]
                    (doseq [[handle group] (map vector handles groups)]
                      (.update digest (pack/read-range-verified-leaves
                                       handle "data" 0 (* 1024 (count group)))))
                    (when (not= expected (hex (.digest digest)))
                      (throw (ex-info "full corpus digest mismatch" {})))))
      random-read (fn []
                    (let [digest (sha)]
                      (doseq [i selected]
                        (.update digest (pack/read-range-verified-leaves
                                         (nth handles (quot i 500)) "data" (* 1024 (mod i 500)) 1024)))
                      (when (not= expected-selected (hex (.digest digest)))
                        (throw (ex-info "random corpus digest mismatch" {})))))
      batched-read (fn []
                     (let [outputs (object-array (count selected))
                           digest (sha)]
                       (doseq [{:keys [folder slots first-slot last-slot]} batches]
                         (let [data (pack/read-range-verified-leaves
                                      (nth handles folder) "data" (* 1024 first-slot)
                                      (* 1024 (inc (- last-slot first-slot))))]
                           (doseq [[position slot] slots]
                             (let [offset (* 1024 (- slot first-slot))]
                               (aset outputs position (Arrays/copyOfRange ^bytes data offset (+ offset 1024)))))))
                       (doseq [piece outputs] (.update digest ^bytes piece))
                       (when (not= expected-selected (hex (.digest digest)))
                         (throw (ex-info "batched corpus digest mismatch" {})))))]
  (full-read)
  (random-read)
  (batched-read)
  (let [full-timing (samples repeats full-read)
        random-timing (samples repeats random-read)
        batched-timing (samples repeats batched-read)
        changes (sort-by key (group-by #(quot % 500) selected))
        updated (mapv (fn [[group-index members]]
                        (let [data (folder-content (nth groups group-index))]
                          (doseq [i members]
                            (aset-byte data (* 1024 (mod i 500)) (byte 33)))
                          [(nth folders group-index) data]))
                      changes)
        rewrite (samples 1 #(doseq [[folder data] updated]
                              (pack/put-data! folder "data" data)))]
    (doseq [[folder data] updated]
      (let [actual (pack/read-range-verified-leaves
                    (pack/recover folder) "data" 0 (alength ^bytes data))]
        (when-not (Arrays/equals ^bytes data ^bytes actual)
          (throw (ex-info "updated Pack digest mismatch" {:folder folder})))))
    (println (json/generate-string
            {:count n :corpus_sha256 expected :pack_count (count groups)
             :changed_pack_count (count updated)
             :rewrite_payload_bytes (reduce + 0 (map #(alength ^bytes (second %)) updated))
             :results {:create create :recover recover
                       :read_all_sha256 full-timing
                       :read_1000_random_sha256 random-timing
                       :read_1000_random_batched_sha256 batched-timing
                       :overwrite_1000_pack_transactions rewrite}}
            {:pretty true}))))
