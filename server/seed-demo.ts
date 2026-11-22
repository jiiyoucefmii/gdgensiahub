// Demo data so the platform can be explored before real use.
// Runs only on an empty database:  npm run seed:demo
// To start over, stop the server and delete the data/ folder.
import { seedDemo } from './demo';

if (!seedDemo()) {
  console.error('The database is not empty. Delete the data/ folder first if you want demo data.');
  process.exit(1);
}
