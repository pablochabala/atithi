// Forgotten password: removes the staff login. Orders and menu are kept.
// Restart the website afterwards and use the new setup link it prints.
import { db } from '../db.js';
db.exec('DELETE FROM sessions; DELETE FROM staff;');
console.log('Staff account removed. Restart the website, then open the setup link it prints.');
