// src/RouletteDisplay.tsx
import React, { useState, useRef, useLayoutEffect } from "react";

// --- Datos ---
const COLOR_MAP: Record<number, "R" | "N" | "V"> = {
  0: "V",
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

const ROULETTE_SEQUENCE = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24,
  16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

// --- Interfaz de Props ---
interface RouletteDisplayProps {
  searchNum: number | null;
}

// --- Componente ---
export default function RouletteDisplay({ searchNum }: RouletteDisplayProps) {
  const searchedNum = searchNum;
  let neighborRightNum: number | null = null;
  let neighborLeftNum: number | null = null;
  const secondaryNeighbors = new Set<number>();

  if (searchedNum !== null) {
    const startIndex = ROULETTE_SEQUENCE.indexOf(searchedNum);
    if (startIndex !== -1) {
      const totalNumbers = ROULETTE_SEQUENCE.length;

      const neighborRightIndex = (startIndex + 11) % totalNumbers;
      const neighborLeftIndex = (startIndex - 11 + totalNumbers) % totalNumbers;
      neighborRightNum = ROULETTE_SEQUENCE[neighborRightIndex];
      neighborLeftNum = ROULETTE_SEQUENCE[neighborLeftIndex];

      secondaryNeighbors.add(
        ROULETTE_SEQUENCE[(neighborRightIndex + 1) % totalNumbers]
      );
      secondaryNeighbors.add(
        ROULETTE_SEQUENCE[
          (neighborRightIndex - 1 + totalNumbers) % totalNumbers
        ]
      );
      secondaryNeighbors.add(
        ROULETTE_SEQUENCE[(neighborLeftIndex + 1) % totalNumbers]
      );
      secondaryNeighbors.add(
        ROULETTE_SEQUENCE[(neighborLeftIndex - 1 + totalNumbers) % totalNumbers]
      );
    }
  }

  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);

  useLayoutEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        setSize(containerRef.current.clientWidth);
      }
    };
    window.addEventListener("resize", updateSize);
    updateSize();
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  const positions = ROULETTE_SEQUENCE.map((_, index) => {
    const totalNumbers = ROULETTE_SEQUENCE.length;
    const angle = (index / totalNumbers) * 2 * Math.PI - Math.PI / 2;
    const radius = 43;
    const centerX = 50;
    const centerY = 50;
    const x = centerX + radius * Math.cos(angle);
    const y = centerY + radius * Math.sin(angle);
    return { x, y };
  });

  return (
    <div className="p-4 bg-white border-t border-b mb-6">
      <h4 className="font-semibold mb-4 text-center">Secuencia de la Ruleta</h4>
      <div
        ref={containerRef}
        className="relative w-full max-w-xs mx-auto"
        style={{ height: size > 0 ? `${size}px` : "auto" }}
      >
        {size > 0 && (
          <div className="absolute top-0 left-0 w-full h-full">
            {ROULETTE_SEQUENCE.map((num, index) => {
              const isSearched = num === searchedNum;
              const isNeighbor =
                num === neighborRightNum || num === neighborLeftNum;
              const isSecondaryNeighbor = secondaryNeighbors.has(num);

              const color = COLOR_MAP[num];
              const bgColor =
                color === "R"
                  ? "bg-red-500"
                  : color === "N"
                  ? "bg-black"
                  : "bg-green-500";

              let highlightClass = "";
              if (isSearched) {
                highlightClass = "ring-4 ring-blue-500 scale-110 z-20";
              } else if (isNeighbor) {
                highlightClass = "ring-4 ring-yellow-400 scale-110 z-10";
              } else if (isSecondaryNeighbor) {
                // ▼▼▼ CAMBIO DE COLOR AQUÍ ▼▼▼
                highlightClass = "ring-4 ring-lime-400";
              }

              const { x, y } = positions[index];
              const style = {
                position: "absolute" as const,
                left: `${x}%`,
                top: `${y}%`,
                transform: "translate(-50%, -50%)",
                width: "26px",
                height: "26px",
                fontSize: "11px",
              };

              return (
                <div
                  key={num}
                  style={style}
                  className={`${bgColor} ${highlightClass} rounded-full text-white flex items-center justify-center font-bold transition-all duration-300`}
                >
                  {num}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
