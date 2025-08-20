// src/App.tsx
import React, { useEffect, useState, useMemo } from "react";
import RouletteDisplay from "./RouletteDisplay"; // <-- AÑADE ESTA LÍNEA
import { casinosCol, entriesCol, db } from "./firebase";
import {
  addDoc,
  deleteDoc,
  doc,
  query,
  onSnapshot,
  orderBy,
  Timestamp,
  DocumentData,
  QuerySnapshot,
  getDocs,
  writeBatch,
} from "firebase/firestore";

const CITIES = ["Zaragoza", "Madrid", "Barcelona"] as const;
type City = (typeof CITIES)[number];

type Casino = { id: string; name: string };
type Entry = {
  id: string;
  number: number;
  createdAt: Date;
  color?: "R" | "N" | "V";
};
type Occurrence = {
  prevEntries: Entry[];
  current: Entry;
  nextEntries: Entry[];
};

// —— Nuevas constantes para primos y sectores ——
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31];

const SECTOR_VECINOS = [
  22, 18, 29, 7, 28, 12, 35, 3, 26, 0, 32, 15, 19, 4, 21, 2, 25,
];
const SECTOR_TERCIO_RUEDA = [27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33];
const SECTOR_HUERFANOS = [1, 20, 14, 31, 9, 17, 34, 6];
// ————————————————————————————————

// —— Mapeo fijo de número → color ——
const COLOR_MAP: Record<number, "R" | "N" | "N"> = {
  0: "V", // ahora el 0 es verde
  // rojos:
  1: "R",
  3: "R",
  5: "R",
  7: "R",
  9: "R",
  12: "R",
  14: "R",
  16: "R",
  18: "R",
  19: "R",
  21: "R",
  23: "R",
  25: "R",
  27: "R",
  30: "R",
  32: "R",
  34: "R",
  36: "R",
  // negros:
  2: "N",
  4: "N",
  6: "N",
  8: "N",
  10: "N",
  11: "N",
  13: "N",
  15: "N",
  17: "N",
  20: "N",
  22: "N",
  24: "N",
  26: "N",
  28: "N",
  29: "N",
  31: "N",
  33: "N",
  35: "N",
};

export default function App() {
  const [city, setCity] = useState<City>(CITIES[0]);
  const [casinos, setCasinos] = useState<Casino[]>([]);
  const [selectedCasino, setSelectedCasino] = useState<Casino | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [entriesInput, setEntriesInput] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchNum, setSearchNum] = useState<number | null>(null);
  // Controla si mostramos el registro de apuestas
  const [showBetLog, setShowBetLog] = useState(false);
  // Fecha cuyo formulario de registro queremos abrir
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // ——— Registro de apuestas: fechas pre-generadas ———
  const [betDates, setBetDates] = useState<string[]>([]);
  // -----------------------
  // Estado para almacenar las ocurrencias "globales"
  const [globalOccs, setGlobalOccs] = useState<
    { casinoName: string; occs: Occurrence[] }[]
  >([]);
  // -----------------------

  useEffect(() => {
    // Rango: del 13 julio 2025 al 31 diciembre 2025
    const start = new Date(2025, 6, 13); // mes 6 = julio
    const end = new Date(2025, 11, 31); // mes 11 = diciembre
    const dates: string[] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      dates.push(d.toISOString().slice(0, 10)); // "YYYY-MM-DD"
    }
    setBetDates(dates);
  }, []);
  // —————————————————————————————————————————

  // Load casinos
  useEffect(() => {
    const q = query(casinosCol(city), orderBy("createdAt"));
    return onSnapshot(q, (snap: QuerySnapshot<DocumentData>) => {
      setCasinos(
        snap.docs.map((d) => ({ id: d.id, name: d.data().name as string }))
      );
      setSelectedCasino(null);
      setEntries([]);
      setEntriesInput("");
      setSearchInput("");
      setSearchNum(null);
    });
  }, [city]);

  // Add casino
  const addCasino = async () => {
    const name = prompt("Nombre del nuevo casino:");
    if (!name) return;
    await addDoc(casinosCol(city), { name, createdAt: Timestamp.now() });
  };

  // Borra un casino y sus entradas en un batch
  const deleteCasinoAndEntries = async (casinoId: string) => {
    if (
      !confirm("¿Seguro que quieres eliminar este casino y todo su historial?")
    )
      return;

    // 1) Lee todas las entries de ese casino
    const q = query(entriesCol(city, casinoId));
    const snap = await getDocs(q);

    // 2) Crea un batch
    const batch = writeBatch(db);

    // 3) Marca cada entry para borrar
    snap.docs.forEach((d) => batch.delete(d.ref));

    // 4) Marca el documento del casino para borrar
    const casinoRef = doc(casinosCol(city), casinoId);
    batch.delete(casinoRef);

    // 5) Ejecuta el batch
    await batch.commit();
  };

  // Load entries when casino changes
  useEffect(() => {
    if (!selectedCasino) return;
    const q = query(entriesCol(city, selectedCasino.id), orderBy("createdAt"));
    return onSnapshot(q, (snap: QuerySnapshot<DocumentData>) => {
      setEntries(
        snap.docs.map((d) => ({
          id: d.id,
          number: d.data().number as number,
          createdAt: d.data().createdAt.toDate(),
          color: d.data().color as "R" | "N" | undefined,
        }))
      );
      setEntriesInput("");
      setSearchInput("");
      setSearchNum(null);
    });
  }, [city, selectedCasino]);

  // Add entries
  // Add entries (solo número, color inferido automáticamente)
  const addEntries = async () => {
    if (!selectedCasino) return;
    const tokens = entriesInput
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t);
    if (!tokens.length) {
      alert("Escribe al menos un número (0–36).");
      return;
    }

    const invalid: string[] = [];
    const parsed: { number: number; color?: "R" | "N" }[] = [];

    for (const tok of tokens) {
      const num = parseInt(tok, 10);
      if (isNaN(num) || num < 0 || num > 36) {
        invalid.push(tok);
        continue;
      }
      const color = COLOR_MAP[num]; // inferido del mapa
      parsed.push({ number: num, color });
    }

    if (!parsed.length) {
      alert(`Tokens inválidos: ${invalid.join(", ")}`);
      return;
    }
    if (invalid.length) alert(`Se ignoraron: ${invalid.join(", ")}`);

    for (const { number, color } of parsed) {
      const docData: any = { number, createdAt: Timestamp.now() };
      if (color) docData.color = color;
      await addDoc(entriesCol(city, selectedCasino.id), docData);
    }
    setEntriesInput("");
  };

  // Delete one entry
  const deleteEntry = async (id: string) => {
    if (!selectedCasino) return;
    await deleteDoc(doc(db, "entries", city, selectedCasino.id, id));
  };

  // Handle search
  const handleSearch = () => {
    const n = parseInt(searchInput, 10);
    if (isNaN(n) || n < 0 || n > 36) {
      alert("Número inválido (0–36).");
      return;
    }
    setSearchNum(n);
    fetchGlobalOccurrences(n);
  };

  // ------------------------------------------------
  // Calcula las ocurrencias en *todos* los casinos
  const fetchGlobalOccurrences = async (num: number) => {
    const all: { casinoName: string; occs: Occurrence[] }[] = [];
    for (const c of casinos) {
      // 1) Lee TODAS las tiradas de ese casino
      const snap = await getDocs(entriesCol(city, c.id));
      const arr = snap.docs.map((d) => ({
        id: d.id,
        number: d.data().number as number,
        createdAt: d.data().createdAt.toDate(),
        color: d.data().color as "R" | "N" | "V" | undefined,
      })) as Entry[];

      // 2) Repite el mismo algoritmo de "ocurrencias" de tu useMemo
      const occ: Occurrence[] = [];
      arr.forEach((e, i) => {
        if (e.number === num) {
          const prev = arr.slice(Math.max(0, i - 2), i);
          const next = arr.slice(i + 1, i + 3);
          occ.push({ prevEntries: prev, current: e, nextEntries: next });
        }
      });
      all.push({ casinoName: c.name, occs: occ });
    }
    setGlobalOccs(all);
  };
  // ------------------------------------------------

  // Compute stats and analytics
  const searchResults = useMemo<{
    count: number;
    occurrences: Occurrence[];
    mostPrev: { number: number; count: number } | null;
    mostNext: { number: number; count: number } | null;
    mostPrevColor: { color: string; count: number } | null;
    mostNextColor: { color: string; count: number } | null;
    patterns: string[];
    parityTrend10: { pares: number; impares: number; pred: string };
    parityTrend20: { pares: number; impares: number; pred: string };
    nextColorProb10: { R: number; N: number };
    nextColorProb20: { R: number; N: number };
    hot20: number[];
    hot30: number[];
    // restored metrics:
    spinsSinceLast: number | null;
    currentDozenStreak: number;
    dozenRepeatProb: number;
    intervalStats: { mean: number; std: number } | null;
    colorStreak: { color: "R" | "N" | null; length: number };
    jumpStats: { small: number; large: number };
    coverageSuggestion: string;
    parityStreak: { tipo: "par" | "impar" | null; length: number };
  } | null>(() => {
    if (searchNum === null) return null;

    // Base accumulators
    const occ: Occurrence[] = [];
    const prevCount: Record<number, number> = {};
    const nextCount: Record<number, number> = {};
    const prevColorCount: Record<string, number> = {};
    const nextColorCount: Record<string, number> = {};
    const tripleCount: Record<string, number> = {};

    entries.forEach((e, i) => {
      if (e.number === searchNum) {
        const prevEntries = entries.slice(Math.max(0, i - 2), i);
        const nextEntries = entries.slice(i + 1, i + 3);
        occ.push({ prevEntries, current: e, nextEntries });
        const p = prevEntries[prevEntries.length - 1];
        if (p) {
          prevCount[p.number] = (prevCount[p.number] || 0) + 1;
          if (p.color)
            prevColorCount[p.color] = (prevColorCount[p.color] || 0) + 1;
        }
        const nx = nextEntries[0];
        if (nx) {
          nextCount[nx.number] = (nextCount[nx.number] || 0) + 1;
          if (nx.color)
            nextColorCount[nx.color] = (nextColorCount[nx.color] || 0) + 1;
        }
        const seq = [
          ...prevEntries.map((x) => x.number),
          searchNum,
          ...nextEntries.map((x) => x.number),
        ];
        for (let j = 0; j + 2 < seq.length; j++) {
          const key = seq.slice(j, j + 3).join("-");
          tripleCount[key] = (tripleCount[key] || 0) + 1;
        }
      }
    });

    const pick = <T extends string | number>(obj: Record<T, number>) => {
      let best: { key: T; count: number } | null = null;
      for (const k in obj) {
        const key = (
          typeof k === "string" && !isNaN(+k) ? (+k as any) : k
        ) as T;
        const cnt = obj[key];
        if (!best || cnt > best.count) best = { key, count: cnt };
      }
      return best;
    };
    const mp = pick(prevCount),
      mn = pick(nextCount);
    const mpc = pick(prevColorCount as any),
      mnc = pick(nextColorCount as any);
    const patterns = Object.entries(tripleCount)
      .filter(([, c]) => c >= 2)
      .map(([seq]) => seq.split("-").join(", "));

    // Windows
    const last10 = entries.slice(-10),
      last20 = entries.slice(-20),
      last30 = entries.slice(-30);
    // ——  Primos ——
    const primeCount = entries.filter((e) => PRIMES.includes(e.number)).length;
    const primeIdxs = entries
      .map((e, i) => (PRIMES.includes(e.number) ? i : -1))
      .filter((i) => i >= 0);
    let primeIntervalStats: { mean: number; std: number } | null = null;
    if (primeIdxs.length >= 2) {
      const ints = primeIdxs
        .slice(1)
        .map((_, j) => primeIdxs[j + 1] - primeIdxs[j]);
      const mean = ints.reduce((a, b) => a + b, 0) / ints.length;
      const std = Math.sqrt(
        ints.map((x) => (x - mean) ** 2).reduce((a, b) => a + b, 0) /
          ints.length
      );
      primeIntervalStats = { mean, std };
    }
    let primeStreak = 0;
    for (let i = entries.length - 1; i >= 0; i--) {
      if (PRIMES.includes(entries[i].number)) primeStreak++;
      else break;
    }
    const primeRatio10 =
      last10.filter((e) => PRIMES.includes(e.number)).length / 10;
    const primeRatio20 =
      last20.filter((e) => PRIMES.includes(e.number)).length / 20;
    const primeRatio30 =
      last30.filter((e) => PRIMES.includes(e.number)).length / 30;

    // —— Sectores call-bets (últ. 20) ——
    const sectorFreq = { vecinos: 0, "tercio rueda": 0, huerfanos: 0 };
    last20.forEach((e) => {
      if (SECTOR_VECINOS.includes(e.number)) sectorFreq.vecinos++;
      else if (SECTOR_TERCIO_RUEDA.includes(e.number))
        sectorFreq["tercio rueda"]++;
      else if (SECTOR_HUERFANOS.includes(e.number)) sectorFreq.huerfanos++;
    });
    sectorFreq.vecinos /= last20.length;
    sectorFreq["tercio rueda"] /= last20.length;
    sectorFreq.huerfanos /= last20.length;
    // —————————————————————————————

    // 1) Parity trend 10
    const pares10 = last10.filter((e) => e.number % 2 === 0).length;
    const impares10 = last10.length - pares10;
    const pred10 =
      pares10 > impares10 ? "par" : impares10 > pares10 ? "impar" : "empate";

    // 2) Parity trend 20
    const pares20 = last20.filter((e) => e.number % 2 === 0).length;
    const impares20 = last20.length - pares20;
    const pred20 =
      pares20 > impares20 ? "par" : impares20 > pares20 ? "impar" : "empate";

    // 3) Next color prob 10
    const col10 = last10.map((e) => e.color).filter((c): c is "R" | "N" => !!c);
    const r10 = col10.filter((c) => c === "R").length;
    const n10 = col10.filter((c) => c === "N").length;
    const tot10 = r10 + n10;
    const nextColorProb10 = {
      R: tot10 ? r10 / tot10 : 0,
      N: tot10 ? n10 / tot10 : 0,
    };

    // 4) Next color prob 20
    const col20 = last20.map((e) => e.color).filter((c): c is "R" | "N" => !!c);
    const r20 = col20.filter((c) => c === "R").length;
    const n20 = col20.filter((c) => c === "N").length;
    const tot20 = r20 + n20;
    const nextColorProb20 = {
      R: tot20 ? r20 / tot20 : 0,
      N: tot20 ? n20 / tot20 : 0,
    };

    // 5) Hot numbers
    const freq20: Record<number, number> = {};
    last20.forEach((e) => (freq20[e.number] = (freq20[e.number] || 0) + 1));
    const hot20 = Object.entries(freq20)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([n]) => +n);
    const freq30: Record<number, number> = {};
    last30.forEach((e) => (freq30[e.number] = (freq30[e.number] || 0) + 1));
    const hot30 = Object.entries(freq30)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([n]) => +n);

    // Restored metrics:
    // Spins since last
    const lastIdx = entries.map((e) => e.number).lastIndexOf(searchNum);
    const spinsSinceLast = lastIdx >= 0 ? entries.length - 1 - lastIdx : null;
    // Dozen streak & repeat prob
    const dozenOf = (n: number) => (n === 0 ? 0 : Math.ceil(n / 12));
    const last = entries[entries.length - 1];
    let currentDozenStreak = 0;
    if (last) {
      const dz = dozenOf(last.number);
      for (let i = entries.length - 1; i >= 0; i--) {
        if (dozenOf(entries[i].number) === dz) currentDozenStreak++;
        else break;
      }
    }
    let sameDz = 0,
      totalDz = 0;
    for (let i = 1; i < entries.length; i++) {
      totalDz++;
      if (dozenOf(entries[i].number) === dozenOf(entries[i - 1].number))
        sameDz++;
    }
    const dozenRepeatProb = totalDz ? sameDz / totalDz : 0;
    // Interval stats
    const idxs = entries
      .map((e, i) => (e.number === searchNum ? i : -1))
      .filter((i) => i >= 0);
    let intervalStats: { mean: number; std: number } | null = null;
    if (idxs.length >= 2) {
      const intervals = idxs.slice(1).map((_, j) => idxs[j + 1] - idxs[j]);
      const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const std = Math.sqrt(
        intervals.map((x) => (x - mean) ** 2).reduce((a, b) => a + b, 0) /
          intervals.length
      );
      intervalStats = { mean, std };
    }
    // Color streak
    let colorStreak = { color: null as "R" | "N" | null, length: 0 };
    for (let i = entries.length - 1; i >= 0; i--) {
      const c = entries[i].color || null;
      if (!colorStreak.color) colorStreak.color = c;
      if (c === colorStreak.color) colorStreak.length++;
      else break;
    }
    // Jump stats
    let small = 0,
      large = 0;
    for (let i = 1; i < entries.length; i++) {
      const d = Math.abs(entries[i].number - entries[i - 1].number);
      if (d <= 5) small++;
      if (d >= 20) large++;
    }
    // Coverage suggestion
    const coverageSuggestion =
      "Cubrir docena " +
      (last ? dozenOf(last.number) : "—") +
      ", color " +
      (nextColorProb10.R > nextColorProb10.N ? "Rojo" : "Negro");
    // Parity streak
    let parityStreak = { tipo: null as "par" | "impar" | null, length: 0 };
    for (let i = entries.length - 1; i >= 0; i--) {
      const p = entries[i].number % 2 === 0 ? "par" : "impar";
      if (!parityStreak.tipo) parityStreak.tipo = p;
      if (p === parityStreak.tipo) parityStreak.length++;
      else break;
    }

    return {
      count: occ.length,
      occurrences: occ,
      mostPrev: mp ? { number: mp.key as number, count: mp.count } : null,
      mostNext: mn ? { number: mn.key as number, count: mn.count } : null,
      mostPrevColor: mpc
        ? { color: mpc.key as string, count: mpc.count }
        : null,
      mostNextColor: mnc
        ? { color: mnc.key as string, count: mnc.count }
        : null,
      patterns,
      parityTrend10: { pares: pares10, impares: impares10, pred: pred10 },
      parityTrend20: { pares: pares20, impares: impares20, pred: pred20 },
      nextColorProb10,
      nextColorProb20,
      hot20,
      hot30,
      spinsSinceLast,
      currentDozenStreak,
      dozenRepeatProb,
      intervalStats,
      colorStreak,
      jumpStats: { small, large },
      coverageSuggestion,
      parityStreak,
      primeCount,
      primeIntervalStats,
      primeStreak,
      primeRatio10,
      primeRatio20,
      primeRatio30,
      sectorFreq,
    };
  }, [searchNum, entries]);

  return (
    <div className="min-h-screen p-6 bg-gray-100">
      <h1 className="text-2xl font-bold mb-6">Historial de Ruleta</h1>
      <button
        onClick={() => setShowBetLog((prev) => !prev)}
        className="mb-4 px-4 py-2 bg-indigo-500 text-white rounded hover:bg-indigo-600"
      >
        Historial de apuestas
      </button>

      {/* —— Pestaña Registro de apuestas —— */}
      {/* — Pestaña Registro de apuestas — */}
      {showBetLog && (
        <section className="mb-6">
          <h2 className="text-xl font-semibold mb-2">Registro de apuestas</h2>
          <ul className="space-y-1 max-h-48 overflow-y-auto">
            {betDates.map((date) => (
              <li
                key={date}
                className="p-2 border rounded hover:bg-gray-100 cursor-pointer"
                onClick={() => {
                  /* … */
                }}
              >
                {date}
                <button
                  onClick={() => setSelectedDate(date)}
                  className="ml-4 px-2 py-1 bg-green-500 text-white rounded hover:bg-green-600"
                >
                  Nuevo registro
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Ciudad */}
      <div className="mb-4">
        <label className="block mb-1">Ciudad:</label>
        <select
          className="p-2 border rounded"
          value={city}
          onChange={(e) => setCity(e.target.value as City)}
        >
          {CITIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Casinos */}
      <div className="mb-6">
        <div className="flex items-center mb-2">
          <h2 className="text-xl mr-4">Casinos en {city}:</h2>
          <button
            onClick={addCasino}
            className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600"
          >
            + Añadir
          </button>
        </div>
        <ul className="space-y-1">
          {casinos.map((c) => (
            <li
              key={c.id}
              className="flex justify-between items-center p-2 border rounded cursor-pointer 
       {selectedCasino?.id===c.id?'bg-blue-100 border-blue-400':'bg-white border-gray-300'}"
            >
              <span onClick={() => setSelectedCasino(c)} className="flex-1">
                {c.name}
              </span>
              <button onClick={() => deleteCasinoAndEntries(c.id)}>
                Eliminar
              </button>
            </li>
          ))}
          {!casinos.length && (
            <li className="text-gray-500">No hay casinos.</li>
          )}
        </ul>
      </div>

      {selectedCasino && (
        <section>
          <h3 className="text-xl mb-2">
            Historial de {selectedCasino.name} ({city})
          </h3>

          {/* Input nuevo */}
          <div className="mb-4 flex space-x-2">
            <input
              type="text"
              className="flex-1 p-2 border rounded"
              placeholder="Ej: 7, 12R, 3N"
              value={entriesInput}
              onChange={(e) => setEntriesInput(e.target.value)}
            />
            <button
              onClick={addEntries}
              className="px-3 py-1 bg-green-500 text-white rounded hover:bg-green-600"
            >
              + Añadir Números
            </button>
          </div>

          {/* Timeline completo */}
          <div className="relative mb-6">
            <div className="absolute top-4 left-0 right-0 border-t-2 border-gray-300" />
            <div className="relative flex space-x-8 px-2 overflow-x-auto">
              {entries.map((ent) => {
                const bg =
                  ent.color === "R"
                    ? "bg-red-500"
                    : ent.color === "N"
                    ? "bg-black"
                    : ent.color === "V"
                    ? "bg-green-500"
                    : "bg-blue-500";
                return (
                  <div key={ent.id} className="flex flex-col items-center z-10">
                    <div
                      className={`${bg} w-8 h-8 rounded-full text-white flex items-center justify-center`}
                    >
                      {ent.number}
                    </div>
                    <span className="text-xs text-gray-500 mt-1">
                      {ent.createdAt.toLocaleTimeString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Panel de búsqueda */}
          <div className="p-4 bg-white border rounded mb-6">
            <h4 className="font-semibold mb-2">Buscar número</h4>
            <div className="flex space-x-2 mb-4">
              <input
                type="text"
                className="flex-1 p-2 border rounded"
                placeholder="0–36"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button
                onClick={handleSearch}
                className="px-4 py-2 bg-indigo-500 text-white rounded hover:bg-indigo-600"
              >
                Buscar
              </button>
            </div>
            
            {searchResults && <RouletteDisplay searchNum={searchNum} />}


            {searchResults && (
              <>
                <p className="mb-2">
                  <strong>Veces salido:</strong> {searchResults.count}
                </p>

                {/* Ocurrencias */}
                <div className="space-y-4 mb-4">
                  {searchResults.occurrences.map((o, idx) => (
                    <div key={idx} className="relative">
                      <div className="absolute top-4 left-0 right-0 border-t-2 border-gray-300" />
                      <div className="relative flex space-x-4 px-2 overflow-x-auto">
                        {[...o.prevEntries, o.current, ...o.nextEntries].map(
                          (ent, i2) => {
                            const bg =
                              ent.color === "R"
                                ? "bg-red-500"
                                : ent.color === "N"
                                ? "bg-black"
                                : ent.color === "V"
                                ? "bg-green-500"
                                : "bg-blue-500";
                            return (
                              <div
                                key={i2}
                                className="flex flex-col items-center z-10"
                              >
                                <div
                                  className={`${bg} w-8 h-8 rounded-full text-white flex items-center justify-center`}
                                >
                                  {ent.number}
                                </div>
                                <span className="text-xs text-gray-500 mt-1">
                                  {ent.createdAt.toLocaleTimeString()}
                                </span>
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-8">
                  <h4 className="text-xl font-semibold mb-4">
                    Veces salido (global por casino)
                  </h4>
                  {globalOccs
                    .filter((g) => g.casinoName !== selectedCasino?.name)
                    .map(({ casinoName, occs }) => (
                      <div key={casinoName} className="mb-8">
                        <p className="font-semibold mb-2">
                          {casinoName} ({occs.length} veces)
                        </p>

                        {/* — mini–timeline igual al local — */}
                        <div className="space-y-4">
                          {occs.map((o, idx) => (
                            <div key={idx} className="relative">
                              <div className="absolute top-4 left-0 right-0 border-t-2 border-gray-300" />
                              <div className="relative flex space-x-4 px-2 overflow-x-auto py-2">
                                {[
                                  ...o.prevEntries,
                                  o.current,
                                  ...o.nextEntries,
                                ].map((ent, i2) => {
                                  const bg =
                                    ent.color === "R"
                                      ? "bg-red-500"
                                      : ent.color === "N"
                                      ? "bg-black"
                                      : "bg-green-500";
                                  return (
                                    <div
                                      key={i2}
                                      className="flex flex-col items-center z-10"
                                    >
                                      <div
                                        className={`${bg} w-8 h-8 rounded-full text-white flex items-center justify-center`}
                                      >
                                        {ent.number}
                                      </div>
                                      <span className="text-xs text-gray-500 mt-1">
                                        {ent.createdAt.toLocaleTimeString()}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                        {/* ———————————————————————— */}
                      </div>
                    ))}
                </div>

                {/* Estadísticas básicas */}
                {searchResults.mostPrev && (
                  <p>
                    <strong>Anterior más frecuente:</strong>{" "}
                    {searchResults.mostPrev.number} (
                    {searchResults.mostPrev.count} veces)
                  </p>
                )}
                {searchResults.mostNext && (
                  <p>
                    <strong>Siguiente más frecuente:</strong>{" "}
                    {searchResults.mostNext.number} (
                    {searchResults.mostNext.count} veces)
                  </p>
                )}
                {searchResults.mostPrevColor && (
                  <p>
                    <strong>Color anterior más frecuente:</strong>{" "}
                    {searchResults.mostPrevColor.color} (
                    {searchResults.mostPrevColor.count} veces)
                  </p>
                )}
                {searchResults.mostNextColor && (
                  <p>
                    <strong>Color siguiente más frecuente:</strong>{" "}
                    {searchResults.mostNextColor.color} (
                    {searchResults.mostNextColor.count} veces)
                  </p>
                )}
                {searchResults.patterns.length > 0 && (
                  <div className="mt-4">
                    <strong>Patrones posibles:</strong>
                    <ul className="list-disc list-inside">
                      {searchResults.patterns.map((pat, i) => (
                        <li key={i}>{pat}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Nuevas analíticas */}
                <div className="mt-4 space-y-1">
                  <p>
                    <strong>Tendencia par/impar últ. 20:</strong>{" "}
                    {searchResults.parityTrend20.pares} pares /{" "}
                    {searchResults.parityTrend20.impares} impares → predicción:{" "}
                    {searchResults.parityTrend20.pred}
                  </p>
                  <p>
                    <strong>Tendencia par/impar últ. 10:</strong>{" "}
                    {searchResults.parityTrend10.pares} pares /{" "}
                    {searchResults.parityTrend10.impares} impares → predicción:{" "}
                    {searchResults.parityTrend10.pred}
                  </p>
                  <p>
                    <strong>Prob. color sig. últ. 20:</strong>{" "}
                    {(searchResults.nextColorProb20.R * 100).toFixed(1)}% Rojo /{" "}
                    {(searchResults.nextColorProb20.N * 100).toFixed(1)}% Negro
                  </p>
                  <p>
                    <strong>Prob. color sig. últ. 10:</strong>{" "}
                    {(searchResults.nextColorProb10.R * 100).toFixed(1)}% Rojo /{" "}
                    {(searchResults.nextColorProb10.N * 100).toFixed(1)}% Negro
                  </p>
                  <p>
                    <strong>Números calientes (ventana 30):</strong>{" "}
                    {searchResults.hot30.join(", ")}
                  </p>
                  <p>
                    <strong>Números calientes (ventana 20):</strong>{" "}
                    {searchResults.hot20.join(", ")}
                  </p>
                  <p>
                    <strong>Spins desde última aparición:</strong>{" "}
                    {searchResults.spinsSinceLast ?? 0}
                  </p>
                  <p>
                    <strong>Racha docena actual:</strong>{" "}
                    {searchResults.currentDozenStreak} tiradas
                  </p>
                  <p>
                    <strong>Prob. repetir docena:</strong>{" "}
                    {(searchResults.dozenRepeatProb * 100).toFixed(1)}%
                  </p>
                  {searchResults.intervalStats && (
                    <p>
                      <strong>Intervalo medio:</strong>{" "}
                      {searchResults.intervalStats.mean.toFixed(1)} tiradas (σ={" "}
                      {searchResults.intervalStats.std.toFixed(1)})
                    </p>
                  )}
                  <p>
                    <strong>Racha color:</strong>{" "}
                    {searchResults.colorStreak.color ?? "—"} (
                    {searchResults.colorStreak.length} tiradas)
                  </p>
                  <p>
                    <strong>Racha par/impar actual:</strong>{" "}
                    {searchResults.parityStreak.tipo ?? "—"} (
                    {searchResults.parityStreak.length} tiradas)
                  </p>
                  <p>
                    <strong>Saltos ≤5:</strong> {searchResults.jumpStats.small}{" "}
                    / ≥20: {searchResults.jumpStats.large}
                  </p>
                  <p>
                    <strong>Sugerencia cobertura:</strong>{" "}
                    {searchResults.coverageSuggestion}
                  </p>
                  <p>
                    <strong>Total primos en historial:</strong>{" "}
                    {searchResults.primeCount}
                  </p>
                  {searchResults.primeIntervalStats && (
                    <p>
                      <strong>Intervalo medio primos:</strong>{" "}
                      {searchResults.primeIntervalStats.mean.toFixed(1)} tiradas
                      (σ= {searchResults.primeIntervalStats.std.toFixed(1)})
                    </p>
                  )}
                  <p>
                    <strong>Racha primos actual:</strong>{" "}
                    {searchResults.primeStreak} tiradas
                  </p>
                  <p>
                    <strong>% primos últ. 10:</strong>{" "}
                    {(searchResults.primeRatio10 * 100).toFixed(1)}%
                  </p>
                  <p>
                    <strong>% primos últ. 20:</strong>{" "}
                    {(searchResults.primeRatio20 * 100).toFixed(1)}%
                  </p>
                  <p>
                    <strong>% primos últ. 30:</strong>{" "}
                    {(searchResults.primeRatio30 * 100).toFixed(1)}%
                  </p>
                  <p>
                    <strong>Sector Vecinos:</strong>{" "}
                    {(searchResults.sectorFreq.vecinos * 100).toFixed(1)}%<br />
                    <strong>Tercio rueda:</strong>{" "}
                    {(searchResults.sectorFreq["tercio rueda"] * 100).toFixed(
                      1
                    )}
                    %<br />
                    <strong>Huérfanos:</strong>{" "}
                    {(searchResults.sectorFreq.huerfanos * 100).toFixed(1)}%
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Lista detallada */}
          <div className="p-4 bg-white border rounded h-64 overflow-auto">
            {entries.map((ent) => (
              <div
                key={ent.id}
                className="py-1 border-b last:border-b-0 flex justify-between items-center"
              >
                <span>Núm. {ent.number}</span>
                <div className="flex items-center space-x-4">
                  <span className="text-sm text-gray-500">
                    {ent.createdAt.toLocaleTimeString()}
                  </span>
                  <button
                    onClick={() => deleteEntry(ent.id)}
                    className="text-red-600 hover:underline"
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            ))}
            {!entries.length && (
              <p className="text-gray-500">Aún no hay tiradas.</p>
            )}
          </div>
        </section>
      )}
      {/* Modal / Panel de nueva sesión para la fecha */}
      {selectedDate && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center">
          <div className="bg-white p-6 rounded shadow-lg w-96">
            <h3 className="text-lg font-semibold mb-4">
              Nuevo registro — {selectedDate}
            </h3>
            {/* Aquí tu formulario: ejemplo básico */}
            <label className="block mb-2">
              Casino:
              <select
                className="w-full mt-1 p-2 border rounded"
                // onChange={...} bind a un estado casinoLog.casinoId
              >
                <option value="">Selecciona casino</option>
                {casinos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block mb-2">
              Pérdidas antes de ganar (N):
              <input
                type="number"
                className="w-full mt-1 p-2 border rounded"
                // onChange={...} bind a un estado casinoLog.losses
              />
            </label>
            {/* Botones de acción */}
            <div className="mt-4 flex justify-end space-x-2">
              <button
                onClick={() => {
                  // Aquí tu función para guardar en Firestore,
                  // usando selectedDate + campos del formulario
                  setSelectedDate(null);
                }}
                className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
              >
                Guardar
              </button>
              <button
                onClick={() => setSelectedDate(null)}
                className="px-4 py-2 bg-gray-300 rounded hover:bg-gray-400"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
