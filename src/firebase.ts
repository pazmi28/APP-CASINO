// src/firebase.ts
import { initializeApp } from "firebase/app";
import {
  getFirestore,
  collection,
  CollectionReference,
  Timestamp,
} from "firebase/firestore";

// 🔥 Sustituye estos valores con los de tu proyecto Firebase
const firebaseConfig = {
  apiKey: "AIzaSyCc7e_hqwp5DEY7AhSiOrq0FZuBFGdTVVs",
  authDomain: "app-casino-99e34.firebaseapp.com",
  projectId: "app-casino-99e34",
  storageBucket: "app-casino-99e34.firebasestorage.app",
  messagingSenderId: "306436807343",
  appId: "1:306436807343:web:11a0166d415c584bf9d25a",
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

// Colección de casinos (igual)
export const casinosCol = (city: string) =>
  collection(db, "casinos", city, "list") as CollectionReference<{
    name: string;
    createdAt: Timestamp;
  }>;

// Colección de entradas con color opcional
export const entriesCol = (city: string, casinoId: string) =>
  collection(db, "entries", city, casinoId) as CollectionReference<{
    number: number;
    color?: "R" | "N";
    createdAt: Timestamp;
  }>;
