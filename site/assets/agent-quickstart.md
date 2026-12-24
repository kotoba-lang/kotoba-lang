# Kotoba quick start for coding agents

Kotoba is a small, statically typed Lisp. The compiler is called `amu`. It turns one `.kotoba` file into a native program, without a C compiler, a JVM or a separate runtime.

Kotoba looks like Clojure but is a different language. Read "Rules" and "Instead of" before you write code: most first attempts fail on the points listed there.

- Status: preview. The binaries are not signed; check the SHA-256. Names and syntax can change between previews.
- This page is for `amu` v0.1.0-preview.2. Every program below was compiled and run with that version, and the output shown is the real output.
- To try a program without installing anything: https://kotoba-lang.org/play/

## Install

macOS on Apple silicon, with Homebrew 7:

```sh
brew install kotoba-lang/kotoba/amu
```

Without Homebrew, on macOS (Apple silicon) or Linux (x86-64). It writes only to the current directory and downloads about 2 MB:

```sh
V=v0.1.0-preview.2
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
2. `amu check hello.kotoba` finds mistakes without running anything. It prints `ok`, or the first error with its line and column. Fix that one and check again.
3. `amu run hello.kotoba` runs it. You see what the program printed, then the value that `main` returned. To test a function, put `(assert (= 42 (f 6)))` in `main`: a false `assert` stops the program.
4. `amu compile hello.kotoba -o hello` makes an executable. On macOS, add `--runtime-profile amu-command` to make a command that prints only its own output and uses the value of `main` as its exit code.

## A first program

```kotoba
(ns hello (:export [main]))

(defn- say [text :string] :i64
  (let [_ (typed-cap-call :io/write :string :string (str text "\n"))]
    0))

(defn- square [n :i64] :i64
  (* n n))

(defn main [] :i64
  (say "Hello")
  (dotimes [i 3]
    (say (str i " squared is " (square i))))
  0)
```

```text
Hello
0 squared is 0
1 squared is 1
2 squared is 4
0
```

The last `0` is the value of `main`. There is no `println`. Copy `say` into your program when you need to print. `say` ends the line, so build a whole line with `str` first and print it once.

## Rules

1. A file starts with `(ns name (:export [main]))`. Everything else is `def`, `defn`, `defn-`, `defrecord`, `defprotocol` or `extend-protocol`. A `def` has no type: `(def limit 100)`. Its value is a literal: an integer, a string, a keyword or a vector.
2. `main` takes no parameters and returns `:i64`.
3. Write a type after every parameter, and the result type after the parameter list: `(defn- add [a :i64 b :i64] :i64 (+ a b))`. Functions made with `fn` take no types: `(fn [x] (* x x))`.
4. The types must match exactly. Nothing is converted for you.
5. `if` takes a test and two branches. The test must be a `:bool`, not a number. Both branches have the same type. Without an else branch, use `when`.
6. `cond` ends with `:else`.
7. There is no `nil`. A value that may be missing has an option type.
8. One `let` cannot bind the same name twice: `(let [x 1 x (+ x 1)] …)` is an error. An inner `let`, `loop` or `fn` can use a name again.
9. Values do not change. `conj` and `assoc` return a new value. Use `loop` and `recur` to carry values from one round to the next. The one exception is `vector-assoc!`: see "Thousands of elements".
10. Functions can be written in any order and can call each other. A file cannot define the same name twice.
11. A function body, a `let` and a `do` can hold several expressions. The last one is the result.
12. A function can call itself. A call in the last position uses no stack, however often it repeats. Keep other nested calls below 5,000: more stops a program on Linux.

## Types

| Type | Values | Notes |
|---|---|---|
| `:i64` | `42`, `-7`, `0xff` | 64-bit integer. Overflow wraps around. |
| `:bool` | `true`, `false` | Not a number. |
| `:string` | `"text\n"` | UTF-8. Positions and lengths count bytes. |
| `:f64` | `1.5` | Has its own operations: `f64-add`, not `+`. |
| `:vector-i64` | `[1 2 3]`, `[]` | Integers only. |
| `[:list T]` | `(typed-list-new [:list :string] "a" "b")` | For strings, records and other lists. |
| `[:map K V]` | `{"a" 1}` | Empty: `(typed-map-new [:map :string :i64])`. |
| `[:set T]` | `(typed-set-new [:set :string] "a" "b")` | |
| `[:option T]` | `(option-some-of [:option T] x)`, `(option-none-of [:option T])` | A value or nothing. |
| `[:result T E]` | `(result-ok-of [:result T E] x)`, `(result-err-of [:result T E] e)` | A value or an error. |
| `[:ref :name/Point]` | `(->Point 3 4)` | A record. `name` is the name in `ns`. |
| `[:fn [[A B] R]]` | `(fn [a b] …)` | A function from A and B to R. |

## Operations

Integers: `+` `-` `*` `quot` `rem` `mod` `inc` `dec` `=` `not=` `<` `<=` `>` `>=` `zero?` `pos?` `neg?` `bit-and` `bit-or` `bit-xor` `bit-not` `i64-shift-left` `i64-shift-right`. `min` and `max` take exactly two numbers; `+`, `-`, `*` and the comparisons take two or more. `quot` and `rem` round toward zero, `mod` has the sign of the divisor: for -7 and 2 they give -3, -1 and 1.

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
| `(parse-long s)` | `[:option :i64]` |

Collections: `count`, `nth` and `conj` work on `:vector-i64` and `[:list T]`. For a string use `string-length`, not `count`. `(vector-assoc v i x)` returns a copy of the vector with position `i` replaced. `map`, `filter` and `doseq` work only on `:vector-i64`, and their results are integers too. `(reduce f start xs)` needs a start value.

Maps: `(get m key default)`, `(assoc m key value)`, `(contains? m key)`, `(dissoc m key)`, `(count m)`, `(keys m)`. `keys` gives a list in ascending order. In this version a map holds at most 31 entries and a set 32. One more stops the program, so do not use a map for data of unknown size.

Floating point: `f64-add` `f64-sub` `f64-mul` `f64-div` `f64-sqrt` `f64-abs`; comparisons `f64-lt` `f64-le` `f64-gt` `f64-ge` `f64-eq`; conversions `(i64-to-f64-rounded n)` and `(f64-to-i64-truncating x)`. `str` does not accept an `:f64`: scale it and print the integer.

## Instead of

| You may want | Write |
|---|---|
| `(println x)` | `(say (str x))`, with `say` from the first program |
| `(/ a b)` | `(quot a b)` |
| `(even? n)`, `(odd? n)` | `(= 0 (rem n 2))`, `(not= 0 (rem n 2))` |
| `(abs n)` | `(if (neg? n) (- n) n)` |
| `(max a b c)` | `(max a (max b c))` |
| `nil`, `(nil? x)` | An option, and `if-some` |
| `(range n)` | `(dotimes [i n] …)`, or a `loop` |
| `(for [x xs] …)`, `(while …)` | `loop` and `recur` |
| `(first xs)`, `(last xs)`, `(empty? xs)` | `(nth xs 0)`, `(nth xs (- (count xs) 1))`, `(= 0 (count xs))` |
| `(subs s i j)` | `(string-substring s i j)` |
| A character such as `\a` | A string of one byte, `(string-substring s i (+ i 1))`, or its number, `(string-byte-at s i)` |
| A string from a byte number | `(string-from-utf8 (bytes-from-vector-i64 [97]))` is `"a"` |
| `["a" "b"]` | `(typed-list-new [:list :string] "a" "b")` |
| `(sort xs)`, `(reverse xs)`, `(split s t)` | Write a loop |
| `#(* % %)`, `'x`, `#_` | `(fn [x] (* x x))`; quoting and `#` forms do not exist |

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

(defn- ones [n :i64] :vector-i64
  (loop [v []]
    (if (= n (count v)) v (recur (conj v 1)))))

(defn main [] :i64
  (loop [step 2
         marks (ones 50)]
    (if (> (* step step) 50)
      (- (reduce + 0 marks) 2)
      (recur (+ step 1) (cross-out marks step)))))
```

```text
15
```

### Thousands of elements

`vector-assoc` copies the whole vector each time, and on macOS `conj` does too. Up to a few hundred elements this does not matter. With 20,000 elements a loop runs out of memory. Then make the vector at its full size with `(vector-alloc n)`, which holds zeros, and use `vector-assoc!`, which changes the vector in place.

Pass the result of `vector-assoc!` on, and never use the old name again. The same holds for a function that changes its vector and returns it, such as `cross-out` below: the vector you gave it is used up. The compiler does not check this yet.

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

(defn- say [text :string] :i64
  (let [_ (typed-cap-call :io/write :string :string (str text "\n"))]
    0))

(defn- shelf [] [:list [:ref :library/Book]]
  (typed-list-new [:list [:ref :library/Book]]
    (->Book "Kokoro" 248)
    (->Book "Botchan" 176)))

(defn- longer-than [books [:list [:ref :library/Book]] pages :i64] [:option [:ref :library/Book]]
  (loop [i 0]
    (cond
      (= i (count books)) (option-none-of [:option [:ref :library/Book]])
      (> (:pages (nth books i)) pages) (option-some-of [:option [:ref :library/Book]] (nth books i))
      :else (recur (+ i 1)))))

(defn- report [pages :i64] :i64
  (if-some [book (longer-than (shelf) pages)]
    (say (str (:title book) " has " (:pages book) " pages"))
    (say (str "nothing over " pages " pages"))))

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

### Maps

```kotoba
(ns stock (:export [main]))

(defn- say [text :string] :i64
  (let [_ (typed-cap-call :io/write :string :string (str text "\n"))]
    0))

(defn- add [stock [:map :string :i64] name :string n :i64] [:map :string :i64]
  (assoc stock name (+ n (get stock name 0))))

(defn main [] :i64
  (let [empty (typed-map-new [:map :string :i64])
        stock (add (add (add empty "tea" 3) "rice" 5) "tea" 4)
        names (keys stock)]
    (dotimes [i (count names)]
      (say (str (nth names i) ": " (get stock (nth names i) 0))))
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

## Permissions

A program cannot reach anything outside itself unless the host grants it. A request looks like `(typed-cap-call :io/write :string :string text)`: the name of the permission, the type sent, the type returned, and the value. `amu run` grants printing and the command-line arguments. When a program asks for something that is not granted, it stops with an error: on macOS a sentence that names the permission, on Linux a line that starts with `KEXE_CAP`. That is the intended result, not a bug to work around.

The first command-line argument is `(typed-cap-call :cli/args :string :string "0")`, the second is `"1"`. Pass them after `--`:

```sh
amu run greet.kotoba -- Mei
```

Standard input does not work on macOS in this preview.

## Common errors

| Message | Usual reason |
|---|---|
| `E2101 unknown or unsupported form` | That function does not exist. See "Instead of". |
| `E2102 unknown symbol` | `nil`, a misspelled name, or an operator passed as a value to something other than `map` and `reduce`. |
| `E2104 type mismatch in 'f'` | An argument of `f` has another type: a number in a string operation, `["a"]` instead of a list, a number as a test. |
| `E2109`, `E2110` | `cond` without `:else`; `if` without an else branch. |
| `E2112 duplicate local` | The same name bound twice in one `let`. |
| `E2121 result of 'f' does not match` | The body returns another type than the one you declared. |
| `E1005 unsupported reader syntax` | `#(…)`, `\a`, `'x` or `#_`. |
| `program stopped (signal 4)` or `(signal 5)`, `KEXE_TRAP` | A position outside a vector, list or string; division by zero; a false `assert`; a map with more than 31 entries or a set with more than 32; or no memory left, for example because of a loop that never ends or that copies a large vector. |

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
