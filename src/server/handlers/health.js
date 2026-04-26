import { Buffer } from "node:buffer";
import plainHandler from "./plain.js";

export default plainHandler(200, Buffer.from("OK", "utf8"));
