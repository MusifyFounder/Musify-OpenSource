import {test,expect} from '@playwright/test';

test('authenticated admin directory refresh, search and management use the API bridge',async({page})=>{
 const profile={email:'admin@example.test',name:'Developer',provider:'google',isSuperAdmin:true,subscriptionTier:'musify',currentPlan:'Musify'};
 const session={accessToken:'test-bearer',refreshToken:'test-refresh',profile};
 await page.addInitScript(session=>sessionStorage.setItem('session',JSON.stringify(session)),session);
 const rows=[{...profile,_id:'admin'}, {email:'listener@example.test',name:'Listener',customDisplayName:'Listener',username:'listener',customUsername:'listener',_id:'listener',currentPlan:'Free',subscriptionTier:'free',isBanned:false}];
 const authHeaders=[];let error=false;
 await page.route('http://127.0.0.1:8787/**',async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, authorization','Access-Control-Allow-Methods':'GET, POST, PATCH, OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let body={success:true};let status=200;
   if(path==='/auth/refresh')body=session;
   if(path==='/me')body=profile;
   if(path==='/music/search')body=[];
   if(path.startsWith('/admin/')){
     authHeaders.push(request.headers().authorization);
     if(path==='/admin/users'){if(error){status=502;body={error:'Atlas directory query failed: test detail'}}else body={users:rows,total:rows.length};}
     else {const input=request.postDataJSON();const row=rows.find(r=>r.email===input.targetEmail);
       if(path==='/admin/plan'){row.subscriptionTier=input.tier;row.currentPlan=input.tier[0].toUpperCase()+input.tier.slice(1);}
       if(path==='/admin/ban')row.isBanned=input.isBanned;
     }
   }
   return route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('/');
 await page.locator('.app-sidebar').getByRole('button',{name:'Admin Panel',exact:true}).click();
 await expect(page.getByRole('button',{name:/Users Directory/})).toContainText('2');
 await page.getByPlaceholder('Search directory by email, username, or plan...').fill('listener');
 await page.getByRole('button',{name:'Manage',exact:true}).click();
 await page.getByRole('combobox').selectOption('Pro');
 await page.getByRole('button',{name:'Apply Plan Overwrite'}).click();
 await expect(page.getByText('Plan updated to Pro',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Ban User',exact:true}).click();
 await expect(page.getByRole('button',{name:'Unban User',exact:true})).toBeVisible();
 error=true;await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await expect(page.getByText('Atlas directory query failed: test detail',{exact:true})).toBeVisible();
 expect(authHeaders.length).toBeGreaterThan(4);expect(authHeaders.every(value=>value==='Bearer test-bearer')).toBe(true);
});
