import {test,expect,type Page} from '@playwright/test';
test.setTimeout(120000);
async function mapRoom(page:Page,name:string){const map=page.getByRole('dialog',{name:'공간 이동',exact:true});if(!await map.isVisible())await page.getByRole('button',{name:'공간 이동',exact:true}).click();await map.getByRole('button',{name:name+' 입장',exact:true}).click();}
async function role(page:Page,value:string){const map=page.getByRole('dialog',{name:'공간 이동',exact:true});if(await map.isVisible())await map.getByRole('button',{name:'공간 이동 닫기'}).click();if(!await page.locator('details').first().getAttribute('open').then(v=>v!==null))await page.locator('summary').click();await page.getByLabel('입장 권한 체험').selectOption(value);}
async function action(page:Page,name:string){await page.getByRole('button',{name:'이 공간에서 할 일',exact:true}).click();await page.getByRole('button',{name,exact:true}).click();}
test('four distinct rooms reuse one renderer and keep private office controls in the office',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/campus-tour');await mapRoom(page,'문샷 자료실');const world=page.frameLocator('iframe');await expect(world.getByRole('button',{name:'무료 자료 받기',exact:true})).toBeVisible({timeout:90000});const src=await page.locator('iframe').getAttribute('src');
 await mapRoom(page,'문샷 라이브홀');await expect(world.getByRole('button',{name:'라이브 보기',exact:true})).toBeVisible();await expect(world.getByRole('button',{name:'라이브 다시보기',exact:true})).toHaveCount(0);
 await mapRoom(page,'문샷 공부방');await expect(world.getByRole('button',{name:'앉아서 집중',exact:true})).toBeVisible();
 await mapRoom(page,'내 AI 사무실');await expect(world.getByRole('button',{name:'업무 관리',exact:true})).toBeVisible();await world.getByRole('button',{name:'업무 관리',exact:true}).click();const office=page.getByRole('dialog',{name:'내 AI 사무실 · 업무 관리',exact:true});await expect(office.getByRole('heading',{name:'새 작업 요청'})).toBeVisible();await office.getByLabel('이루고 싶은 목표').fill('문샷 미리보기에서 확인할 가상 업무');await office.getByRole('button',{name:'요청 보관하기',exact:true}).click();await expect(office.getByText('요청을 보관했어요.',{exact:false})).toBeVisible();await office.press('Escape');await expect(office).toBeHidden();await world.getByRole('button',{name:'업무 관리',exact:true}).click();await expect(office.getByRole('button').filter({hasText:'문샷 미리보기에서 확인할 가상 업무'})).toHaveCount(1);await office.press('Escape');await expect(page.locator('iframe')).toHaveAttribute('src',src!);expect(errors).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('guest, future enrollment and expired access cannot open member rooms',async({page})=>{
 const writes:string[]=[];page.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});await page.goto('/campus-tour');
 for(const value of ['guest','expired','waiting']){await role(page,value);await mapRoom(page,'내 AI 사무실');const gate=page.getByRole('dialog',{name:'공간 입장 안내',exact:true});await expect(gate).toBeVisible();await expect(page.getByRole('heading',{name:'새 작업 요청'})).toHaveCount(0);await gate.getByRole('button',{name:'라이브홀로 돌아가기',exact:true}).click();await expect(gate).toBeHidden();await mapRoom(page,'문샷 공부방');await expect(gate).toBeVisible();await gate.getByRole('button',{name:'공간 입장 안내 닫기'}).click();}
 await role(page,'student');await mapRoom(page,'내 AI 사무실');await action(page,'내 AI 직원');await expect(page.getByRole('heading',{name:'직원 추가',exact:true})).toBeVisible();await page.getByRole('button',{name:'내 AI 직원 닫기'}).click();await role(page,'guest');await expect(page.getByRole('banner').first()).toContainText('문샷 라이브홀');expect(writes).toEqual([]);
});
test('all roles see exactly the four remaining destinations even with a legacy welcome link',async({page})=>{
 await page.goto('/campus-tour?welcome=1');
 const map=page.getByRole('dialog',{name:'공간 이동',exact:true});
 for(const value of ['waiting','student','admin','expired','guest']){
  await page.getByLabel('지도에서 권한 체험').selectOption(value);
  await expect(map.getByRole('button',{name:/ 입장$/})).toHaveCount(4);
  await expect(map.getByRole('button',{name:'문샷 개강 준비실 입장'})).toHaveCount(0);
 }
});
test('map role switch and WASD movement work across separate scenes',async({page,isMobile})=>{
 test.skip(isMobile,'Keyboard movement is desktop; mobile scene entry is covered above.');
 await page.goto('/campus-tour');await page.getByLabel('지도에서 권한 체험').selectOption('waiting');await mapRoom(page,'문샷 공부방');await expect(page.getByRole('dialog',{name:'공간 입장 안내',exact:true})).toBeVisible();await page.getByRole('button',{name:'공간 입장 안내 닫기'}).click();await expect(page.getByRole('dialog',{name:'공간 이동',exact:true})).toBeHidden();await page.getByRole('button',{name:'공간 이동',exact:true}).click();await page.getByLabel('지도에서 권한 체험').selectOption('student');
 const world=page.frameLocator('iframe'),root=world.locator('#office');
 for(const [name,id] of [['문샷 라이브홀','live'],['문샷 자료실','library'],['문샷 공부방','study'],['내 AI 사무실','office']]){
  await mapRoom(page,name);
  await expect(page.getByRole('dialog',{name:'공간 이동',exact:true})).toBeHidden();
  await expect(root).toHaveAttribute('data-room',id,{timeout:90000});
  // The scene may already be loaded while the map still owns keyboard input.
  await expect(root).toHaveJSProperty('inert',false);
  await root.focus();
  await expect(root).toBeFocused();
  const x=await root.getAttribute('data-player-x');
  await page.keyboard.down('d');
  try{await expect(root).not.toHaveAttribute('data-player-x',x!,{timeout:10000});}
  finally{await page.keyboard.up('d');}
  expect(await world.locator('canvas.office-gl').count()).toBe(1);
 }
});
