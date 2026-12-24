const fs=require("node:fs"),https=require("node:https"),dns=require("node:dns"),{Readable}=require("node:stream"),{syncBuiltinESMExports}=require("node:module");
const host="feeds.huygen-test.example",dir=__dirname+"/feeds/";
const lookup=dns.promises.lookup,get=https.get;
dns.promises.lookup=async(h,o)=>h===host?[{address:"93.184.215.14",family:4}]:lookup(h,o);
https.get=function(options,answered){
  if(options&&options.hostname===host){
    const name=options.path.split("/").pop().split("?")[0];
    const answer=Readable.from([fs.readFileSync(dir+name)]);answer.statusCode=200;answer.headers={};
    setImmediate(()=>answered(answer));return{on(){return this}};
  }
  return get.apply(this,arguments);
};
syncBuiltinESMExports();
const offset=4*86400000,RealDate=Date;
function ShiftedDate(...a){const now=RealDate.now()+offset;if(!new.target)return new RealDate(now).toString();return Reflect.construct(RealDate,a.length?a:[now],new.target)}
ShiftedDate.prototype=RealDate.prototype;ShiftedDate.parse=RealDate.parse;ShiftedDate.UTC=RealDate.UTC;ShiftedDate.now=()=>RealDate.now()+offset;
globalThis.Date=ShiftedDate;
