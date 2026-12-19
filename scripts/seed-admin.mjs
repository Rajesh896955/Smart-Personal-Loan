import { readFileSync } from "fs";
import { resolve } from "path";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const serviceAccountPath = resolve(process.cwd(), "serviceAccountKey.json");
const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, "utf-8"));

initializeApp({
  credential: cert(serviceAccount),
});

const db = getFirestore();

async function seedAdmin() {
  const docRef = await db.collection("users").add({
    email: "rk5037723@gmail.com",
    phone: "8969554697",
    role: "admin",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    status: "active",
  });
  console.log("Document written to 'users' collection with ID:", docRef.id);
  process.exit(0);
}

seedAdmin().catch((err) => {
  console.error("Error adding document:", err);
  process.exit(1);
});
