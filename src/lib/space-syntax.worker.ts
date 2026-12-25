/** The measuring takes seconds in a dense city, so it stays off the page's own thread. */
import { measureSyntax } from './space-syntax'

onmessage = ({ data }: MessageEvent<Parameters<typeof measureSyntax>>) => postMessage(measureSyntax(...data))
