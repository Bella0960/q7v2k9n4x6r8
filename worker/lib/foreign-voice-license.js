// Pinned upstream OpenRAIL-M license version. Model distribution is gated by
// active account + explicit acceptance; no personal speech or recording data.
export const FOREIGN_VOICE_LICENSE_VERSION='supertonic3-3cadd1ee6394adea1bd021217a0e650ede09a323';
export const FOREIGN_VOICE_LICENSE_STATUS='/api/voice-license/status';
export function isForeignVoiceModelPath(path){
 let decoded;try{decoded=decodeURIComponent(path);}catch{decoded=path;}
 return decoded.replace(/\/{2,}/g,'/').toLowerCase().startsWith('/shared/foreign-voice-pack/pack/');
}
