// Argon2id в окремому потоці: обчислення займає ~0,3 с і 64 МБ пам'яті,
// тож головний процес не зупиняється, а пам'ять звільняється разом із потоком.
import { parentPort, workerData } from "node:worker_threads";
import sodium from "libsodium-wrappers-sumo";

await sodium.ready;
const { phrase, salt, opslimit, memlimit } = workerData;
const key = sodium.crypto_pwhash(
  sodium.crypto_secretbox_KEYBYTES,
  phrase,
  sodium.from_base64(salt, sodium.base64_variants.ORIGINAL),
  opslimit,
  memlimit,
  sodium.crypto_pwhash_ALG_ARGON2ID13
);
parentPort.postMessage(key);
