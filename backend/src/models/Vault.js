import mongoose from "mongoose";

// Сейф паролів учнів (один запис). Відкритий ключ шифрує паролі без участі вчителя,
// секретний — зашифрований ключем, виведеним з майстер-фрази (Argon2id). Фраза ніде не зберігається.
// Формат сумісний із сейфом geo_CO_46 (libsodium: crypto_box_seal, crypto_pwhash, crypto_secretbox).
const vaultSchema = new mongoose.Schema({
  _id: { type: String, default: "main" },
  publicKey: { type: String, required: true },
  encSecretKey: { type: String, required: true },
  salt: { type: String, required: true },
  nonce: { type: String, required: true },
  opslimit: { type: Number, required: true },
  memlimit: { type: Number, required: true }
}, { timestamps: true });

export const Vault = mongoose.model("Vault", vaultSchema);
