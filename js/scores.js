/**
 * Score storage in Cloud Firestore (collection "scores").
 * The Firebase SDK is loaded lazily from the official CDN.
 */
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
let dbPromise = null;

/**
 * Tells whether firebase-config.js has been filled in.
 * @returns {boolean} true when the configuration looks usable
 */
export function isConfigured() {
  return !!firebaseConfig.apiKey && firebaseConfig.apiKey !== 'REMPLACER';
}

/**
 * Initialises Firebase once and returns Firestore with its helper functions.
 * @returns {Promise<{db: object, fs: object}>} Firestore instance and module
 */
function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const { initializeApp } = await import(SDK + 'firebase-app.js');
      const fs = await import(SDK + 'firebase-firestore.js');
      const app = initializeApp(firebaseConfig);
      return { db: fs.getFirestore(app), fs };
    })();
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

/**
 * Saves a finished game.
 * @param {string} playerId player id (M, N or J)
 * @param {number} score final score
 * @returns {Promise<string>} id of the created document
 */
export async function saveScore(playerId, score) {
  const { db, fs } = await getDb();
  const ref = await fs.addDoc(fs.collection(db, 'scores'), {
    player: playerId,
    score: Math.round(score),
    playedAt: fs.serverTimestamp(),
  });
  return ref.id;
}

/**
 * Reads the 10 best scores ever.
 * @returns {Promise<Array<{id: string, player: string, score: number, playedAt: Date|null}>>} best scores
 */
export async function loadTop10() {
  const { db, fs } = await getDb();
  const q = fs.query(fs.collection(db, 'scores'), fs.orderBy('score', 'desc'), fs.limit(10));
  const snap = await fs.getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      player: data.player,
      score: data.score,
      playedAt: data.playedAt ? data.playedAt.toDate() : null,
    };
  });
}
