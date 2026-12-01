;; Compare two read-only transports for one verified, already-created R1 image.
(require '[awai.fs.raw.bytes :as bytes]
         '[awai.fs.raw.dev :as dev]
         '[awai.fs.raw.filedev :as filedev]
         '[awai.fs.raw.store :as raw]
         '[clojure.java.io :as io])
(import '[java.nio ByteBuffer]
        '[java.nio.channels FileChannel]
        '[java.nio.file Files OpenOption Paths StandardOpenOption]
        '[java.security MessageDigest])

(defn unsupported []
  (throw (UnsupportedOperationException. "test attachment is read-only")))

(defn attached-reader [^FileChannel channel size]
  (reify dev/Dev
    (dev-size [_] size)
    (dev-read [this offset length]
      (dev/check-range! this offset length)
      (let [buffer (ByteBuffer/allocateDirect length)]
        (loop [position offset]
          (when (.hasRemaining buffer)
            (let [n (.read channel buffer position)]
              (when-not (pos? n) (throw (ex-info "short device read" {:at position})))
              (recur (+ position n)))))
        (.flip buffer)
        (let [output (byte-array length)]
          (.get buffer output)
          output)))
    (dev-write [_ _ _] (unsupported))
    (dev-flush [_] (unsupported))
    (dev-trim [_ _ _] (unsupported))
    (dev-lock [_ mode]
      (when-not (= mode :ro) (unsupported))
      ;; The harness owns a new OS-level read-only image attachment.
      (constantly nil))))

(defn observe [handle indices]
  (let [ids (vec (sort (keys (get-in @handle [:state :objects]))))
        sha (MessageDigest/getInstance "SHA-256")]
    (when-not (= (count ids) 20) (throw (ex-info "expected 20 objects" {})))
    (if indices
      (doseq [i indices]
        (.update sha ^bytes (raw/read-object handle (nth ids (quot i 500)) (* (mod i 500) 1024) 1024)))
      (doseq [id ids] (.update sha ^bytes (raw/read-object handle id))))
    (bytes/hex (.digest sha))))

(defn measured [handle indices expected]
  (let [start (System/nanoTime)
        digest (observe handle indices)
        duration (/ (- (System/nanoTime) start) 1e6)]
    (when-not (= digest expected) (throw (ex-info "digest mismatch" {:digest digest})))
    duration))

(let [[image device sample] *command-line-args*
      size (Files/size (Paths/get image (make-array String 0)))
      indices (with-open [input (io/reader sample)] (mapv parse-long (line-seq input)))
      whole "b3cc0b1f474db5b5c82fc07e43b323ea63de29e605222972265f52b8189f7f00"]
  (when-not (re-matches #"/dev/disk[0-9]+" device)
    (throw (ex-info "expected a whole read-only disk-image attachment" {})))
  (with-open [channel (FileChannel/open (Paths/get device (make-array String 0))
                                        (into-array OpenOption [StandardOpenOption/READ]))]
    (let [file-device (filedev/open-image image :ro)
          file (raw/open! file-device {:mode :ro})
          virtual (raw/open! (attached-reader channel size) {:mode :ro})]
      (try
        (let [random-digest (observe file indices)]
          (doseq [h [file virtual]] (measured h nil whole) (measured h indices random-digest))
          (prn {:files 10000 :sample-size (count indices) :whole-sha256 whole :range-sha256 random-digest
                :samples
                (mapv (fn [i]
                        (into {}
                              (for [[label h] (if (even? i) [[:file file] [:virtual virtual]]
                                                  [[:virtual virtual] [:file file]])]
                                [label {:scan-ms (measured h nil whole)
                                        :ranges-ms (measured h indices random-digest)}])))
                      (range 5))}))
        (finally
          (raw/close! virtual)
          (raw/close! file)
          (filedev/close-image file-device))))))
