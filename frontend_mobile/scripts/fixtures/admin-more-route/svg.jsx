// The fixture runs the shipping artwork paths but renders SVG via browser elements
// instead of linking React Native's Metro/Fabric SVG bindings.
const Svg=({accessible,...props})=><svg aria-hidden={accessible===false||undefined} {...props}/>;
export default Svg;
export const Circle=props=><circle {...props}/>;
export const G=props=><g {...props}/>;
export const Path=props=><path {...props}/>;
export const Rect=props=><rect {...props}/>;
