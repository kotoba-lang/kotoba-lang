(require '[awai.fs.raw.bytes :as bytes]
         '[awai.fs.raw.filedev :as filedev]
         '[awai.fs.raw.store :as raw])
(import '[java.security MessageDigest]
        '[java.util Arrays Random])

(defn timed [f]
  (let [start (System/nanoTime)
        value (f)]
    [value (/ (- (System/nanoTime) start) 1e6)]))

(defn fixture [i]
  (Arrays/copyOf
   (.getBytes (apply str (repeat 40 (format "dependency record pkg%04d/f%06d.txt\n" (quot i 500) i))) "UTF-8")
   1024))

(defn sample [n f]
  (mapv (fn [_] (second (timed f))) (range n)))

(let [[path sample-file] *command-line-args*
      files (mapv fixture (range 10000))
      batches (mapv #(apply bytes/concat %) (partition 500 files))
      picked (with-open [reader (clojure.java.io/reader sample-file)]
               (mapv parse-long (line-seq reader)))
      expected (bytes/hex (bytes/sha256 (apply bytes/concat batches)))
      device (filedev/create-image! path (* 64 1024 1024))
      [ids write-ms]
      (try
        (raw/create! device {:lineage (bytes/pattern "bench-r1" 16) :cp-slots 2
                             :cp-slot-size (* 1024 1024) :wal-len (* 1024 1024)})
        (let [writer (raw/open! device)]
          (try
            (timed #(mapv (fn [data]
                            (let [id (raw/create-object! writer)]
                              (raw/append! writer id data)
                              (when-not (= :local-durable (:level (raw/seal! writer id)))
                                (throw (ex-info "unexpected seal response" {})))
                              id)) batches))
            (finally (raw/close! writer))))
        (finally (filedev/close-image device)))
      reader-device (filedev/open-image path :ro)
      [reader open-ms] (timed #(raw/open! reader-device {:mode :ro}))
      scan (fn []
             (let [digest (MessageDigest/getInstance "SHA-256")]
               (doseq [id ids] (.update digest ^bytes (raw/read-object reader id)))
               (when-not (= expected (bytes/hex (.digest digest)))
                 (throw (ex-info "full digest mismatch" {})))))
      range-read (fn []
                   (let [digest (MessageDigest/getInstance "SHA-256")
                         wanted (MessageDigest/getInstance "SHA-256")]
                     (doseq [i picked]
                       (.update digest ^bytes (raw/read-object reader (nth ids (quot i 500)) (* 1024 (mod i 500)) 1024))
                       (.update wanted ^bytes (nth files i)))
                     (when-not (Arrays/equals (.digest digest) (.digest wanted))
                       (throw (ex-info "range digest mismatch" {})))))]
  (try
    (scan)
    (range-read)
    (prn {:count (count files) :objects (count ids) :sha256 expected
          :write-and-seal-ms write-ms :read-only-open-ms open-ms
          :full-scan-ms (sample 5 scan) :random-ranges-ms (sample 5 range-read)})
    (finally (raw/close! reader) (filedev/close-image reader-device))))
