import { Innertube } from "youtubei.js";

let ytPromise = null;

export function getInnertube() {
  if (!ytPromise) {
    ytPromise = Innertube.create({ generate_session_locally: true }).catch((err) => {
      ytPromise = null;
      throw err;
    });
  }
  return ytPromise;
}
