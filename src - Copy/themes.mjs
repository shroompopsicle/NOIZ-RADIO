/** Colour palette for Discord-native panels. Native buttons retain Discord styling. */
export const THEMES = Object.freeze({
  crimson:     { label:'INDUSTRIAL CRIMSON',hot:'#d6284f',muted:'#38313a' },
  ultraviolet: { label:'ULTRAVIOLET',       hot:'#9560d9',muted:'#302c43' },
  frost:       { label:'ICE BLUE',          hot:'#339eb6',muted:'#293f49' },
  amber:       { label:'AMBER SIGNAL',      hot:'#cc872d',muted:'#483929' },
  midnight:    { label:'MONOCHROME',        hot:'#9ba4af',muted:'#33373b' }
});
export const THEME_OPTIONS = Object.entries(THEMES).map(([value,x])=>({value,label:x.label}));
