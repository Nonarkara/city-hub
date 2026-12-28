/** Thirty walks take a third of a second in a dense city, and longer on a phone: off the page's own thread. */
import { measureWalk } from '../data/city-walk'

onmessage = ({ data }: MessageEvent<Parameters<typeof measureWalk>>) => postMessage(measureWalk(...data))
