import {test} from "node:test";
import assert from "node:assert/strict";
import {planQueue, verifyPlan} from "../src/utils/bulkDefaults.ts";
import {commonSizeLabels, sizeChoiceFor} from "../src/utils/everydayDefaults.ts";
import {optionValue} from "../src/utils/queueDefaults.ts";
import {readFileSync} from "node:fs";

const opt=(key,display_name, choices, def=choices[0][0])=>({key,display_name,group:"general",current_value:choices[0][0],default_value:choices[0][0],driver_default:def,
 choices:choices.map(([name,label])=>({name,label,is_default:name===def}))});
const office=[
 opt("PageSize","Paper",[["Letter","US Letter"],["A4","A4"],["Custom","Custom"]],"A4"),
 opt("ColorModel","Colour",[["Gray","Black and white"],["Color","Full Color"],["Auto","Auto Color"]]),
 opt("Duplex","Sides",[["None","1-sided"],["DuplexNoTumble","Long edge"],["DuplexTumble","Short edge"]]),
 opt("InputSlot","Input",[["Auto","Auto"],["Tray2","Tray 2"]]),
];
const vendor=[
 opt("PageSize","Paper",[["8.5x11","8 1/2x11"],["A4","A4"]]),
 opt("SelectColor","Select Color",[["Gray","Gray"],["FullColor","Full Color"]]),
 opt("KMSelectColor","Select Color",[["Mono","Gray"],["Color","Full Color"]]),
 opt("KMDuplex","2-sided Printing",[["False","1-Sided"],["True","2-Sided"]]),
];
test("bulk mappings use each driver's own supported keys and keep unrelated options",()=>{
 assert.deepEqual(planQueue(office,{size:"Letter",colour:"colour",sides:"long"}).options,{PageSize:"Letter",ColorModel:"Color",Duplex:"DuplexNoTumble"});
 assert.deepEqual(planQueue(vendor,{size:"Letter",colour:"colour",sides:"long"}).options,{PageSize:"8.5x11",SelectColor:"FullColor",KMSelectColor:"Color",KMDuplex:"True"});
 assert.deepEqual(planQueue(office,{size:"",colour:"",sides:""}).options,{});
});
test("unsupported fields stay unchanged, other supported choices may be applied",()=>{
 const mono=[office[0],opt("ColorModel","Colour",[["Gray","Gray"],["Auto","Printer default"]])];
 let plan=planQueue(mono,{size:"A4",colour:"colour",sides:"long"});
 assert.deepEqual(plan.options,{PageSize:"A4"});assert.ok(plan.leftOut.colour);assert.ok(plan.leftOut.sides);
 plan=planQueue(vendor,{size:"",colour:"",sides:"short"});
 assert.deepEqual(plan.options,{});assert.ok(plan.leftOut.sides);
 const unknown={...office[0],driver_default:undefined};
 assert.ok(planQueue([unknown],{size:"Letter",colour:"",sides:""}).leftOut.size);
});
test("paper aliases match while vendor-specific formats remain distinct",()=>{
 assert.deepEqual(commonSizeLabels([office[0],vendor[0]]),["Letter","A4"]);
 const odd=opt("PageSize","Paper",[["P16K","16K"],["Vendor16","16K (195 x 270 mm)"],["Custom","Custom"]]);
 assert.equal(sizeChoiceFor(odd,"16K (197 x 273 mm)").name,"P16K");
 assert.equal(sizeChoiceFor(odd,"16K (195 x 270 mm)").name,"Vendor16");
 assert.equal(sizeChoiceFor(odd,"Custom"),null);
});
test("only driver defaults verify; user lpoptions cannot conceal a failed save",()=>{
 assert.equal(optionValue(office[0]),"A4");
 assert.deepEqual(verifyPlan(office,{PageSize:"Letter",ColorModel:"Gray",Duplex:"DuplexNoTumble"}),{confirmed:["Colour"],unconfirmed:["Paper","Sides"]});
});
test("full app keeps bulk management outside portable entrypoint",()=>{
 const full=readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
 const portable=readFileSync(new URL("../src/PortableApp.tsx",import.meta.url),"utf8");
 assert.match(full,/BulkDefaultsModal/);assert.doesNotMatch(portable,/BulkDefaultsModal|Set defaults…/);
});
