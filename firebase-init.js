import { initializeApp } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-firestore.js";

const firebaseConfig = { 
  apiKey: "AIzaSyACq_nWmS1pJ0pD3O7-QS_IpLOY1PuPa3A", 
  authDomain: "my-todo-website-ab679.firebaseapp.com", 
  projectId: "my-todo-website-ab679", 
  storageBucket: "my-todo-website-ab679.firebasestorage.app", 
  messagingSenderId: "991285821638", 
  appId: "1:991285821638:web:cfb9796d327b620f8257c7", 
  measurementId: "G-4K707J1XJ7" 
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app); 
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
export { sendPasswordResetEmail };
