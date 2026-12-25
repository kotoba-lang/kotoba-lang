# Kotoba quick start for coding agents

Kotoba is a small, statically typed Lisp. The compiler is called `amu`. It turns a `.kotoba` file into a native program for macOS or Linux, or into a Wasm program, without a C compiler, a JVM or a separate runtime.

Kotoba looks like Clojure but is a different language. Read "Rules" and "Instead of" before you write code: most first attempts fail on the points listed there.

- Status: preview. The binaries are not signed; check the SHA-256. Names and syntax can change between previews.
- This page is for `amu` v0.1.0-preview.4. Every program below was compiled and run with that version, and the output shown is the real output.
- To try a program without installing anything: https://kotoba-lang.org/play/

## Install

macOS on Apple silicon, or Linux x86-64, with Homebrew 7:

```sh
brew install kotoba-lang/kotoba/amu
```

Without Homebrew, on the same systems. It writes only to the current directory and downloads about 2 MB:

```sh
V=v0.1.0-preview.4
P=aarch64-macos            # on Linux: P=x86_64-linux
U=https://github.com/kotoba-lang/amu/releases/download/$V
curl -fLO $U/amu-$V-$P.tar.gz
curl -fLO $U/SHA256SUMS
grep "amu-$V-$P.tar.gz" SHA256SUMS | shasum -a 256 -c -    # on Linux: sha256sum -c -
tar xzf amu-$V-$P.tar.gz
./amu-$V-$P/amu --version
```

If you cannot reach the network, say so. Do not report the later steps as done.

## Write, check, run

1. Write the program to a file such as `hello.kotoba`.
2. `amu check hello.kotoba` finds mistakes without running anything. It prints `ok`, or the first error with its line and column. Fix that one and check again. After `ok` it names each permission that the program needs and `amu run` does not give.
3. `amu run hello.kotoba` runs it. You see what the program printed, then the value that `main` returned. To test a function, put `(assert (= 42 (f 6)))` in `main`: a false `assert` stops the program. A program that stops prints one line that says why, for example `program stopped: division by zero`, and ends with exit code 120.
4. `amu compile hello.kotoba -o hello` makes an executable. `--target x86_64-linux` makes one for Linux, also on a Mac. `--target wasm32-wasi -o hello.wasm` makes a Wasm program for wasmtime.

`amu run` stops a program after 5 seconds of processor time. `--time-limit 60` allows 60 seconds. A compiled program has no limit.

## A first program

```kotoba
(ns hello (:export [main]))

(defn- square [n :i64] :i64
  (* n n))

(defn main [] :i64
  (println "Hello")
  (dotimes [i 3]
    (println i "squared is" (square i)))
  0)
```

```text
Hello
0 squared is 0
1 squared is 1
2 squared is 4
0
```

The last `0` is the value of `main`. `println` takes any number of strings, `:i64` values and booleans, puts one space between them and ends the line. `print` does the same without ending the line. To print the items of a vector or a list, use `doseq`, or join them: `(println (string-join " " xs))`.

## Rules

1. A file starts with `(ns name (:export [main]))`, or with `(ns name (:command main))` for a command: see "Input, files and arguments". Everything else is `def`, `defn`, `defn-`, `defrecord`, `defprotocol` or `extend-protocol`. A `def` has no type: `(def limit 100)`. Its value is a literal: an integer, a string, a keyword or a vector.
2. `main` takes no parameters and returns `:i64`.
3. Write a type after every parameter, and the result type after the parameter list: `(defn- add [a :i64 b :i64] :i64 (+ a b))`. Functions made with `fn` take no types: `(fn [x] (* x x))`. A function you defined can be handed on by its name: `(map square xs)`.
4. The types must match exactly. Nothing is converted for you.
5. `if` takes a test and two branches. The test must be a `:bool`, not a number. Both branches have the same type. Without an else branch, use `when`.
6. `cond` ends with `:else`.
7. There is no `nil`. A value that may be missing has an option type. `(first xs)`, `(last xs)` and `(second xs)` give the item itself, so on a collection without that item they stop the program. Ask `(empty? xs)` first.
8. One `let` cannot bind the same name twice: `(let [x 1 x (+ x 1)] …)` is an error. An inner `let`, `loop` or `fn` can use a name again.
9. Values do not change. `conj` and `assoc` return a new value. Use `loop` and `recur` to carry values from one round to the next. The one exception is `vector-assoc!`: see "Thousands of elements".
10. Functions can be written in any order and can call each other. A file cannot define the same name twice.
11. A function body, a `let` and a `do` can hold several expressions. The last one is the result.
12. A function can call itself. A call in the last position uses no stack, however often it repeats. Other nested calls can go about 300,000 deep in a small function.

## Types

| Type | Values | Notes |
|---|---|---|
| `:i64` | `42`, `-7`, `0xff` | 64-bit integer. Overflow wraps around. |
| `:bool` | `true`, `false` | Not a number. |
| `:string` | `"text\n"` | UTF-8. Positions and lengths count bytes. |
| `:f64` | `1.5` | Has its own operations: `f64-add`, not `+`. |
| `:vector-i64` | `[1 2 3]`, `[]` | Integers only. |
| `[:list T]` | `["a" "b"]`, `(typed-list-new [:list :string])` | For strings, records and other lists. Write the empty list with `typed-list-new`. |
| `[:map K V]` | `{"a" 1}` | Empty: `(typed-map-new [:map :string :i64])`. |
| `[:set T]` | `#{1 2}`, `(typed-set-new [:set :string])` | Write the empty set with `typed-set-new`. |
| `[:option T]` | `(option-some-of [:option T] x)`, `(option-none-of [:option T])` | A value or nothing. `(option-some? o)` asks, `(option-or o default)` takes the value. |
| `[:result T E]` | `(result-ok-of [:result T E] x)`, `(result-err-of [:result T E] e)` | A value or an error. |
| `[:ref :name/Point]` | `(->Point 3 4)` | A record. `name` is the name in `ns`. |
| `[:fn [[A B] R]]` | `(fn [a b] …)`, `#(+ %1 %2)` | A function from A and B to R. |

## Operations

Integers: `+` `-` `*` `quot` `rem` `mod` `inc` `dec` `=` `not=` `<` `<=` `>` `>=` `zero?` `pos?` `neg?` `bit-and` `bit-or` `bit-xor` `bit-not` `i64-shift-left` `i64-shift-right` `even?` `odd?` `abs` `min` `max`. `+`, `-`, `*`, `min`, `max` and the comparisons take two or more. There is no `/`: write `(quot a b)`. `quot` and `rem` round toward zero, `mod` has the sign of the divisor: for -7 and 2 they give -3, -1 and 1.

Logic: `and` `or` `not` `if` `when` `when-not` `cond` `case` (integers and keywords) `do` `let` `loop` `recur`. `(dotimes [i n] …)` runs with `i` from 0 to `n` - 1; it takes one name and one count. `and` and `or` take two or more values and stop at the first one that decides. The result of `when` is a number or a `:bool`: 0 or `false` if the test is false. `->` and `->>` hand a value through several calls: `(->> xs (map f) (reduce + 0))`.

Text (`s` is a string, `i` and `j` are byte positions):

| Write | Get |
|---|---|
| `(str a b c)` | Joins strings and `:i64` values into one string |
| `(string-length s)` | Number of bytes |
| `(string-substring s i j)` | Bytes from `i` up to, not including, `j` |
| `(string-byte-at s i)` | The byte at `i` as a number: 97 for `a` |
| `(string-index-of s t)` | Position of `t` in `s`, or -1 |
| `(string-contains? s t)` | `:bool` |
| `(= s t)` | `:bool` |
| `(string-compare s t)` | Negative, 0 or positive |
| `(string-upper s)`, `(string-fold-case s)` | Upper case, lower case (ASCII only) |
| `(string-replace-all s old new)` | A new string |
| `(string-split s ",")` | A `[:list :string]`. The separator is text; `""` splits into single characters. Empty texts at the end stay in the list |
| `(string-join ", " xs)` | One string from a vector or a list of strings |
| `(string-trim s)` | Without white space at both ends |
| `(string-starts-with? s t)`, `(string-ends-with? s t)` | `:bool` |
| `(parse-long s)` | `[:option :i64]` |

Collections. These work on `:vector-i64` and on `[:list T]`, and give a new value back:

| Write | Get |
|---|---|
| `(count xs)`, `(empty? xs)`, `(nth xs i)` | Length, whether it is empty, one item. For a string, use `string-length` |
| `(first xs)`, `(second xs)`, `(last xs)` | One item. The program stops when it is not there |
| `(rest xs)`, `(take n xs)`, `(drop n xs)`, `(reverse xs)`, `(concat xs ys)`, `(conj xs x)` | A new collection |
| `(sort xs)` | Ascending order, for integers and for strings |
| `(range n)`, `(range from to)`, `(range from to step)` | A vector of integers |
| `(map f xs)`, `(filter f xs)`, `(reduce f start xs)` | `reduce` needs the start value |
| `(for [x xs] …)` | A new collection with one result for every item. One name only, no `:when` |
| `(doseq [x xs] …)` | Runs the body for every item; use it to print |
| `(vector-assoc v i x)` | Only `:vector-i64`: a copy with position `i` replaced |

Maps: `(get m key default)`, `(assoc m key value)`, `(contains? m key)`, `(dissoc m key)`, `(count m)`, `(keys m)`. `keys` gives a list in ascending order. A map written out in the source can have at most 31 entries, a set 32. With `assoc` and `conj` they can grow much larger.

Floating point: `f64-add` `f64-sub` `f64-mul` `f64-div` `f64-sqrt` `f64-abs`; comparisons `f64-lt` `f64-le` `f64-gt` `f64-ge` `f64-eq`; conversions `(i64-to-f64-rounded n)` and `(f64-to-i64-truncating x)`. `str` does not accept an `:f64`: scale it and print the integer.

## Instead of

| You may want | Write |
|---|---|
| `(/ a b)` | `(quot a b)` |
| `nil`, `(nil? x)` | An option, and `if-some` |
| `(while …)` | `(dotimes [i n] …)`, or `loop` and `recur` |
| `(subs s i j)` | `(string-substring s i j)` |
| `(sort-by f xs)`, `(sort > xs)` | `(reverse (sort xs))`, or a loop |
| `(map-indexed f xs)` | `(for [i (range (count xs))] …)` with `(nth xs i)` |
| A character such as `\a` | A string of one byte, `(string-substring s i (+ i 1))`, or its number, `(string-byte-at s i)` |
| A string from a byte number | `(string-from-utf8 (bytes-from-vector-i64 [97]))` is `"a"` |
| `(map string-upper xs)` | `(map (fn [x] (string-upper x)) xs)`. Only functions you defined can be handed on by name |
| `(frequencies xs)`, `(update m k f)` | A loop with `(assoc m k (+ 1 (get m k 0)))` |
| `{}`, `#{}`, `[]` for texts | `(typed-map-new [:map :string :i64])`, `(typed-set-new [:set :i64])`, `(typed-list-new [:list :string])` |
| `'x`, `#_` | Quoting does not exist; a comment starts with `;` |

## Examples

### Carry values through a loop

```kotoba
(ns digits (:export [main]))

(defn- digit? [c :i64] :bool
  (and (>= c 48) (<= c 57)))

(defn- keep-digits [s :string] :string
  (loop [i 0
         out ""]
    (if (= i (string-length s))
      out
      (recur (+ i 1)
             (if (digit? (string-byte-at s i))
               (str out (string-substring s i (+ i 1)))
               out)))))

(defn main [] :i64
  (option-or (parse-long (keep-digits "a4b2c")) -1))
```

```text
42
```

### Build and change a vector

```kotoba
(ns sieve (:export [main]))

(defn- cross-out [marks :vector-i64 step :i64] :vector-i64
  (loop [i (* step step)
         v marks]
    (if (>= i (count v))
      v
      (recur (+ i step) (vector-assoc v i 0)))))

(defn main [] :i64
  (loop [step 2
         marks (for [_ (range 50)] 1)]
    (if (> (* step step) 50)
      (- (reduce + 0 marks) 2)
      (recur (+ step 1) (cross-out marks step)))))
```

```text
15
```

### Thousands of elements

`conj` in a loop is quick, also for a million elements. `vector-assoc` copies the whole vector each time. Up to a few hundred elements this does not matter; for more, make the vector at its full size with `(vector-alloc n)`, which holds zeros, and use `vector-assoc!`, which changes the vector itself.

Every name of that vector sees the change. Pass the result of `vector-assoc!` on, and never use the old name again. The same holds for a function that changes its vector and returns it, such as `cross-out` below: the vector you gave it is used up. The compiler does not check this yet.

```kotoba
(ns primes (:export [main]))

(defn- ones [n :i64] :vector-i64
  (loop [i 0
         v (vector-alloc n)]
    (if (= i n)
      v
      (recur (+ i 1) (vector-assoc! v i 1)))))

(defn- cross-out [marks :vector-i64 step :i64] :vector-i64
  (loop [i (* step step)
         v marks]
    (if (>= i (count v))
      v
      (recur (+ i step) (vector-assoc! v i 0)))))

(defn main [] :i64
  (loop [step 2
         marks (ones 1000000)]
    (if (> (* step step) 1000000)
      (- (reduce + 0 marks) 2)
      (recur (+ step 1) (cross-out marks step)))))
```

```text
78498
```

### Records, lists and values that may be missing

```kotoba
(ns library (:export [main]))

(defrecord Book [title :string pages :i64])

(defn- shelf [] [:list [:ref :library/Book]]
  [(->Book "Kokoro" 248)
   (->Book "Botchan" 176)])

(defn- longer-than [books [:list [:ref :library/Book]] pages :i64] [:option [:ref :library/Book]]
  (loop [i 0]
    (cond
      (= i (count books)) (option-none-of [:option [:ref :library/Book]])
      (> (:pages (nth books i)) pages) (option-some-of [:option [:ref :library/Book]] (nth books i))
      :else (recur (+ i 1)))))

(defn- report [pages :i64] :i64
  (if-some [book (longer-than (shelf) pages)]
    (println (:title book) "has" (:pages book) "pages")
    (println "nothing over" pages "pages")))

(defn main [] :i64
  (report 200)
  (report 900)
  (:pages (assoc (->Book "Sanshiro" 300) :pages 301)))
```

```text
Kokoro has 248 pages
nothing over 900 pages
301
```

### Text

```kotoba
(ns words (:export [main]))

(defn main [] :i64
  (let [words (string-split "pear fig apple" " ")]
    (println (string-join ", " (sort words)))
    (println "first letters:" (string-join "" (map #(string-substring % 0 1) words)))
    (println (reduce + 0 (for [w words] (string-length w))) "letters")
    0))
```

```text
apple, fig, pear
first letters: pfa
12 letters
0
```

### Maps

```kotoba
(ns stock (:export [main]))

(defn- add [stock [:map :string :i64] name :string n :i64] [:map :string :i64]
  (assoc stock name (+ n (get stock name 0))))

(defn main [] :i64
  (let [empty (typed-map-new [:map :string :i64])
        stock (add (add (add empty "tea" 3) "rice" 5) "tea" 4)]
    (doseq [name (keys stock)]
      (println (str name ":") (get stock name 0)))
    0))
```

```text
rice: 5
tea: 7
0
```

### Floating point

```kotoba
(ns heat (:export [main]))

(defn- fahrenheit [celsius :f64] :f64
  (f64-add (f64-div (f64-mul celsius 9.0) 5.0) 32.0))

(defn main [] :i64
  (f64-to-i64-truncating (f64-mul (fahrenheit 36.6) 10.0)))
```

```text
978
```

## Input, files and arguments

These names need no `:require`:

| Write | Get |
|---|---|
| `(read-line)` | The next line of standard input without its end, `[:option :string]`; none at the end |
| `(slurp *in*)` | All of standard input |
| `(slurp path)`, `(spit path text)` | Read a file, write a file. `(spit path text :append true)` adds at the end |
| `(try-slurp path)` | `[:result :string :string]`: the text, or the sentence that says what went wrong |
| `*command-line-args*` | The arguments, `[:list :string]` |
| `(eprintln …)` | Like `println`, to standard error |

With `(:command main)` in the `ns` form, only the program's own output is printed, and the value of `main` is the exit code.

`number.kotoba` prints the lines of a file with their numbers, or those of standard input:

```kotoba
(ns number (:command main))

(defn main [] :i64
  (let [args *command-line-args*
        text (if (empty? args) (slurp *in*) (slurp (first args)))
        lines (string-split (string-trim text) "\n")]
    (dotimes [i (count lines)]
      (println (+ i 1) (nth lines i)))
    0))
```

```sh
printf 'tea\nrice\n' | amu run number.kotoba
```

```text
1 tea
2 rice
```

A program can use no file until the person who runs it names it, with `--allow-read` or `--allow-write` in front of `--`. A folder allows everything below it. The compiled program takes the same two options.

```sh
amu run number.kotoba --allow-read notes.txt -- notes.txt
amu compile number.kotoba -o number
./number --allow-read notes.txt -- notes.txt
```

A command cannot be compiled to Wasm yet.

## Several files

`(:require [NAME])` uses another file. `NAME` is the name in its `ns`, and the file has the same name: `prices.kotoba` for `prices`, `shop/prices.kotoba` for `shop.prices`. Call its functions with an alias:

`prices.kotoba`

```kotoba
(ns prices (:export [with-tax]))

(defn with-tax [yen :i64] :i64
  (quot (* yen 110) 100))
```

`shop.kotoba`

```kotoba
(ns shop (:require [prices :as p]) (:export [main]))

(defn main [] :i64
  (println "tea" (p/with-tax 500))
  0)
```

`--source-path` names the folder that holds the other files:

```sh
amu run shop.kotoba --source-path .
```

```text
tea 550
0
```

`amu check` and `amu compile` take it too. Give the option again for a second folder.

## Permissions

A program cannot reach anything outside itself unless the person who runs it allows it. `amu run` lets it print, read standard input and read its arguments. Files need `--allow-read` or `--allow-write`. Everything else is refused: `program stopped: it asked for :net/dial, which is not allowed`, exit code 126. That is the intended result, not a bug to work around. Tell the user which option allows it, and let them decide.

`amu check FILE` names what the program needs and `amu run` does not give. `amu check FILE --capabilities` lists everything the program can ask for, also in the files it requires. To set a limit, write it in the first file: with `(ns shop (:capabilities [:io/write]) (:export [main]))` the compiler refuses a program that uses anything else.

## Common errors

| Message | Usual reason |
|---|---|
| `E2101 unknown or unsupported form` | That function does not exist. The message says what to write, and names other unknown functions of the file. |
| `E2102 unknown symbol` | `nil`, a misspelled name, or a function of the language passed by its name: write `(fn [x] (string-upper x))`. |
| `E2104 type mismatch in 'f'` | An argument of `f` has another type: a number in a string operation, a parameter without its type, a number as a test, an option where the value is needed, a text put into `[]`. |
| `E2133 cannot infer` | An empty `{}` or `#{}`: see "Instead of". |
| `E2109`, `E2110` | `cond` without `:else`; `if` without an else branch. |
| `E2112 duplicate local` | The same name bound twice in one `let`. |
| `E2121 result of 'f' does not match` | The body returns another type than the one you declared. |
| `E1005 unsupported reader syntax` | `\a`, `'x`, `#_`, or one `#(…)` inside another. |
| `E2176 … does not allow it` | The program uses a permission that `(:capabilities [...])` of the first file does not list. |
| `E6002 … missing` | A required file is not in a folder given with `--source-path`. |
| `program stopped: …` | The line says why: a position outside a vector, list or string, division by zero, a false `assert`. `out of memory` often means a loop that never ends or that copies a large vector: see "Thousands of elements". A program can hold 256 MiB of text in one run. On Linux, lines that start with `KEXE_TRAP` come before it; ignore them. |

## Share a running program

A link can hold a whole program. The part after `#code=` is the source as UTF-8 in base64url without padding. It is decoded in the reader's browser and is not sent to a server.

```sh
python3 -c "import base64,sys; print('https://kotoba-lang.org/play/#code=' + base64.urlsafe_b64encode(sys.stdin.buffer.read()).decode().rstrip('='))" < hello.kotoba
```

## More

- Lessons with editable programs: https://kotoba-lang.org/tour/
- Compiler, releases and published benchmarks: https://github.com/kotoba-lang/amu
- Language specification: https://github.com/kotoba-lang/kotoba-lang
- An older command called `kotoba` (v0.7) also exists. This page is not about it: use `amu`.
