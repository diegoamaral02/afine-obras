// src/firebase.js
// ─────────────────────────────────────────────────────────────────────────────
// SUBSTITUA os valores abaixo pelos da sua conta Firebase:
// Firebase Console → Seu projeto → Configurações → Adicionar app Web
// ─────────────────────────────────────────────────────────────────────────────
import { initializeApp } from "firebase/app";
import { getAuth }       from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { getStorage }    from "firebase/storage";

const firebaseConfig = {
  apiKey:            "AIzaSyBzhRx4tCtVzxhSfSp7_A3aKBazAoIDySI",
  authDomain:        "afine-obras-deaeb.firebaseapp.com",
  projectId:         "afine-obras-deaeb",
  storageBucket:     "afine-obras-deaeb.firebasestorage.app",
  messagingSenderId: "445289736678",
  appId:             "1:445289736678:web:10fdb656ca1ae81cb6ce27",
};

const app      = initializeApp(firebaseConfig);
export const auth    = getAuth(app);
// cópia dos dados no aparelho (apagada ao sair); sem suporte, o SDK usa só a memória
export const db      = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
export const storage = getStorage(app);
export { app };
export default app;
