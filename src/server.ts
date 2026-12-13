import { MoodleClient } from "./moodle.js";
import { cargarConfig } from "./config.js";
import { crearApp } from "./app.js";

const config = cargarConfig(process.env);
const moodle = new MoodleClient(config.moodleUrl, config.moodleToken);

crearApp({ moodle, secreto: config.secreto }).listen(config.puerto, () => {
  console.log(`Conector Campus Virtual UCN escuchando en :${config.puerto}`);
});
