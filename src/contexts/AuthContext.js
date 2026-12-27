// src/contexts/AuthContext.js — v2 sem credencial hardcoded
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail } from "firebase/auth";
import { doc, getDoc, terminate, clearIndexedDbPersistence, waitForPendingWrites } from "firebase/firestore";
import { auth, db } from "../firebase";

const AuthContext = createContext();
export function useAuth() { return useContext(AuthContext); }

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [userProfile,  setUserProfile]  = useState(null);
  const [loading,      setLoading]      = useState(true);

  const entrou = useRef(false);

  // Apaga a cópia local dos dados e recarrega. Com outra aba aberta, a última a sair apaga.
  async function apagarCopia() {
    try { await terminate(db); await clearIndexedDbPersistence(db); }
    catch (e) { console.warn("Cópia local não apagada:", e.code || e.message); }
    window.location.replace("/login");
  }

  async function fetchProfile(uid) {
    try {
      const snap = await getDoc(doc(db, "usuarios", uid));
      if (snap.exists()) return snap.data();
    } catch {}
    return null;
  }

  async function login(email, password) {
    // SEGURANÇA: removido bypass de teste — toda autenticação passa pelo Firebase
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const profile = await fetchProfile(cred.user.uid);
    if (!profile) {
      await signOut(auth);
      throw new Error("Usuário sem cadastro no sistema. Contate o administrador.");
    }
    setUserProfile(profile);
    return cred;
  }

  async function resetPassword(email) {
    return sendPasswordResetEmail(auth, email);
  }

  // Devolve false se a pessoa desistir de sair
  async function logout() {
    const enviado = await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise(r => setTimeout(() => r(false), 4000)),
    ]);
    if (!enviado && !window.confirm("Há alterações que ainda não foram enviadas (sem internet?). Se sair agora elas serão perdidas.\n\nSair mesmo assim?")) return false;
    await signOut(auth);
    return true;
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const profile = await fetchProfile(user.uid);
        if (!profile) {
          await signOut(auth);
          setCurrentUser(null);
          setUserProfile(null);
          setLoading(false);
          return;
        }
        setUserProfile(profile);
        setCurrentUser(user);
        entrou.current = true;
      } else {
        if (entrou.current) { setLoading(true); setTimeout(apagarCopia, 0); return; }
        setCurrentUser(null);
        setUserProfile(null);
      }
      setLoading(false);
    });
    return unsub;
  }, []);

  return (
    <AuthContext.Provider value={{ currentUser, userProfile, login, logout, resetPassword, loading }}>
      {!loading && children}
    </AuthContext.Provider>
  );
}
