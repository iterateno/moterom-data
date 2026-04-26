import { Buffer } from "node:buffer";
import plainHandler from "./plain.js";

export default plainHandler(404, Buffer.from("Not found", "utf8"));
