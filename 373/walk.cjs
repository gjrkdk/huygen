const {createRequire}=require("node:module"),fs=require("node:fs");
const {chromium}=createRequire("/home/worker/work/huygen/373/apps/web/package.json")("@playwright/test");
const D=__dirname,base="http://localhost:3473",out=D+"/out2";fs.mkdirSync(out,{recursive:true});
const host="webcal://feeds.huygen-test.example/";
(async()=>{
  const browser=await chromium.launch();
  const context=await browser.newContext({baseURL:base,timezoneId:"Europe/Amsterdam",locale:"en-GB",viewport:{width:1280,height:900},recordVideo:{dir:D+"/video2",size:{width:1280,height:900}}});
  await context.clock.install({time:new Date(Date.now()+4*86400000)});await context.clock.resume();const page=await context.newPage();page.setDefaultTimeout(60000);
  const email=`verifier-${Date.now()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Test Verifier");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button",{name:"Sign up"}).click();
  await page.getByText("We sent you an email").waitFor();
  let link;for(let i=0;i<40&&!link;i++){for(const f of fs.readdirSync(D+"/outbox")){const raw=fs.readFileSync(D+"/outbox/"+f,"utf8");if(!raw.includes(email))continue;const t=raw.replace(/=\r?\n/g,"").replace(/=3D/g,"=");link??=/http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/.exec(t)?.[0];}await page.waitForTimeout(500);}
  await page.goto(link);await page.getByRole("button",{name:"Confirm and sign in"}).click();await page.waitForURL("**/time");
  const results={};
  const region=page.getByRole("region",{name:"Calendar"});
  async function add(file){
    await page.goto("/profile");
    await region.getByLabel("Link of the calendar").fill(host+file);
    await region.scrollIntoViewIfNeeded();
    await region.getByRole("button",{name:"Add calendar link"}).click();
    await Promise.race([region.getByRole("listitem",{name:"Huygen test"}).waitFor(),region.getByRole("alert").waitFor()]);
    await page.waitForTimeout(1200);
    return {links:await region.getByRole("listitem").allInnerTexts(),alerts:await region.getByRole("alert").allInnerTexts()};
  }
  async function suggestions(shot){
    const seen=[];
    for(const q of ["28dec"]){
      await page.goto("/time");await page.getByRole("listitem",{name:/^Suggested from/}).first().waitFor({timeout:45000});await page.waitForLoadState("networkidle");await page.waitForTimeout(2000);
      const names=await page.getByRole("listitem",{name:/^Suggested from/}).evaluateAll(l=>l.map(e=>{let n=e,h;while(n&&!(h=n.querySelector(":scope > h2, :scope > div > h2")))n=n.parentElement;return (h?h.innerText:"?")+" | "+e.getAttribute("aria-label").split(": ")[1]+" | "+e.innerText.split("\n")[2]}));
      seen.push({q,url:page.url(),heading:await page.locator("h1,h2").allInnerTexts(),names});
      await page.screenshot({path:`${out}/${shot}-${q}.png`,fullPage:true});
    }
    return seen;
  }
  for(const [key,file] of [["0-whole","whole.ics"],["1-rrule","rrule.ics"],["2-colon","colon.ics"]]){
    results[key]={add:await add(file)};
    await page.screenshot({path:`${out}/${key}-profile.png`,fullPage:true});
    results[key].time=await suggestions(key);await page.waitForTimeout(2500);
    await page.goto("/profile");
    const btn=region.getByRole("button",{name:/^Remove:/});
    if(await btn.count()){await btn.first().click();await region.getByRole("listitem").first().waitFor({state:"detached"});}
  }
  results["3-page"]=await add("page.ics");
  await page.screenshot({path:`${out}/3-page-refused.png`,fullPage:true});
  console.log(JSON.stringify(results,null,1));
  await context.close();await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
