(ns wnfs-small
  (:require [awai.wnfs.blocks :as blocks]
            [awai.wnfs.private-node :as node]
            [awai.wnfs.private-tree :as tree]
            [awai.wnfs.wire :as wire]
            ["node:crypto" :as crypto]
            ["node:fs" :as fs]))

(defn pad [n width] (.padStart (str n) width "0"))
(defn filepath [i] [(str "pkg" (pad (quot i 500) 4))
                    (str "f" (pad i 6) ".txt")])
(defn payload [i]
  (let [[parent file] (filepath i)
        line (str "dependency record " parent "/" file "\n")]
    (.subarray (js/Buffer.from (.repeat line 40) "utf8") 0 1024)))

(defn sources [ids]
  (into {} (map (fn [i] [(filepath i) (tree/u8-source (payload i))]) ids)))

(defn timed [f]
  (let [start (js/performance.now)
        result (f)]
    {:result result :milliseconds (- (js/performance.now) start)}))

(let [[output count-str] *command-line-args*
      n (js/Number count-str)
      ids (range n)
      setup (:setup (js->clj (js/JSON.parse (fs/readFileSync "test/corpus/ratchets-rust.json" "utf8"))
                              :keywordize-keys true))
      _ (when (fs/existsSync output) (throw (ex-info "output already exists" {})))
      store (blocks/disk-store output)
      rejected (try
                 (tree/seal-tree store setup (sources (range 1001)) 0)
                 false
                 (catch :default e (= :tree-bound (:code (ex-data e)))))
      _ (when-not (and rejected (zero? (.-length (fs/readdirSync output))))
          (throw (ex-info "1,001-path admission control did not fail cleanly" {})))
      input (sources ids)
      sealed (timed #(tree/seal-tree store setup input 0))
      {:keys [forest access]} (:result sealed)
      opened (timed #(wire/open-forest store forest))
      reader (:result opened)
      read-all (timed #(let [digest (crypto/createHash "sha256")]
                        (doseq [i ids]
                          (node/stream-file store reader (node/resolve-node store reader access (filepath i))
                                            (fn [part] (.update digest (js/Uint8Array.from part)))))
                        (.digest digest "hex")))
      expected (crypto/createHash "sha256")]
  (doseq [i ids] (.update expected (payload i)))
  (when-not (= (.digest expected "hex") (:result read-all))
    (throw (ex-info "WNFS digest mismatch" {})))
  (println (js/JSON.stringify
            (clj->js {:count n :rejected_1001_without_writes rejected :corpus_sha256 (:result read-all)
                      :seal_ms (:milliseconds sealed) :open_lazy_ms (:milliseconds opened)
                      :full_path_resolution_and_read_ms (:milliseconds read-all)
                      :stored_block_count (.-length (fs/readdirSync output))}) nil 2)))
