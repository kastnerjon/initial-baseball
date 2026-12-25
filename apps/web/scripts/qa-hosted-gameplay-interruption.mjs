import { ORIGIN } from './qa-hosted-account-guard.mjs';

async function submitGiveUp(page){
  await page.getByRole('button',{name:'Give up',exact:true}).click();
  await page.getByRole('button',{name:'Yes, give up',exact:true}).click();
}

export async function abortBeforeAdmission(page,wait){
  let aborted=false;
  await page.route(ORIGIN+'/api/daily/resolve',async route=>{
    await route.abort();
    aborted=true;
  },{times:1});
  await submitGiveUp(page);
  await wait(()=>aborted);
}

export async function dropCustomTerminalResponse(page,path,headers,wait){
  let committed=false;
  await page.route(ORIGIN+path,async route=>{
    try{
      const response=await route.fetch({headers:await headers(route.request().headers()),maxRedirects:0,timeout:20000});
      try{
        if(response.status()===200){
          const data=await response.json();
          committed=data.kind==='terminal'&&data.completed===true&&data.hintBundle===null;
        }
      }finally{await response.dispose();}
    }catch{/* The trusted runner logs only the fixed stage label. */}
    finally{await route.abort().catch(()=>{});}
  },{times:1});
  await submitGiveUp(page);
  await wait(()=>committed);
}
