import {expect, test, type Locator} from '@playwright/test';

for (const cohort of ['4','5','6']) {
  test(cohort+'기 검수 캠퍼스는 로비에서 시작하고 해당 기수의 방만 연다', async ({page}) => {
    test.setTimeout(90000);
    await page.goto('/campus/operator?cohort='+cohort);
    const lobby = page.frameLocator('iframe[title="달 풍경 캠퍼스"]');
    await expect(lobby.getByRole('button',{name:/공부방/})).toBeVisible();
    const officeOpen = cohort !== '6';
    await expect(lobby.locator('body')).toHaveAttribute('data-office',officeOpen?'open':'closed');
    await expect(lobby.getByRole('button',{name:/내 AI 사무실/})).toHaveCount(officeOpen?1:0);
    await page.getByRole('button',{name:'공간 이동',exact:true}).click();
    const map = page.getByRole('dialog',{name:'공간 이동'});
    await expect(map.getByRole('button',{name:/내 AI 사무실/})).toHaveCount(officeOpen?1:0);
    if (officeOpen) {
      await map.getByRole('button',{name:/내 AI 사무실/}).click();
    } else {
      await map.getByRole('button',{name:'공간 이동 닫기'}).click();
      await expect(lobby.locator('#walk-scene')).toBeVisible();
      await lobby.getByRole('button',{name:/공부방/}).click();
      // The first tap can land before the scene finishes loading; its immediate entry action is also valid.
      const immediate = lobby.getByRole('button',{name:/바로 입장|공간 열기/});
      if (await immediate.isVisible()) await immediate.click();
    }
    const scene = page.frameLocator('iframe[title="문샷 캠퍼스 3D 미리보기"]');
    await expect(scene.locator('body')).toHaveAttribute('data-room',officeOpen?'office':'study',{timeout:45000});
    if (!officeOpen) {
      await page.goto('/campus/operator?cohort=6&room=office');
      await expect(scene.locator('#office')).toHaveAttribute('data-room','study');
      await expect(scene.getByRole('button',{name:'내 AI 사무실',exact:true})).toHaveCount(0);
    }
    await page.getByRole('button',{name:'공간 나가기 · 로비로'}).click();
    await expect(lobby.getByRole('button',{name:/공부방/})).toBeVisible();
  });
}

test('집중 종료 후 의자에서 일어나 직접 이동하고 다시 앉을 수 있다', async ({page,isMobile}) => {
  test.setTimeout(90000);
  await page.goto('/campus/operator?cohort=6&room=study');
  const scene = page.frameLocator('iframe[title="문샷 캠퍼스 3D 미리보기"]');
  const start = scene.getByRole('button',{name:'앉아서 집중',exact:true});
  const stop = scene.getByRole('button',{name:'앉아서 집중 그만하기',exact:true});
  const dialog = page.getByRole('dialog',{name:'집중과 휴식',exact:true});
  const actor = scene.locator('#office');
  const press = (el:Locator)=>isMobile?el.tap():el.click();
  await page.getByText('더 보기',{exact:true}).click();
  await page.getByRole('button',{name:'공간 전체 보기',exact:true}).click();
  await expect(actor).toHaveAttribute('data-camera-mode','overall');
  await press(start);
  await press(dialog.getByRole('button',{name:'집중과 휴식 닫기'}));
  await expect(stop).toHaveAttribute('aria-pressed','true');
  await press(stop);
  await expect(start).toHaveAttribute('aria-pressed','false');
  const position = async()=>[await actor.getAttribute('data-player-x'),await actor.getAttribute('data-player-y')];
  const before = await position();
  // Drive the same direction pad or keyboard used by a student. Observe the renderer coordinates.
  if (isMobile) {
    const button = scene.getByRole('button',{name:'아래로 이동'});
    const rect = await button.boundingBox();
    if (!rect) throw Error('모바일 이동 버튼을 찾지 못했습니다.');
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height/2}]});
    try { await expect.poll(position).not.toEqual(before); }
    finally { await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await session.detach(); }
  } else {
    await page.keyboard.down('ArrowDown');
    try { await expect.poll(position).not.toEqual(before); }
    finally { await page.keyboard.up('ArrowDown'); }
  }
  await press(start);
  await press(dialog.getByRole('button',{name:'앉아서 집중 그만하기',exact:true}));
  await expect(dialog).toHaveCount(0);
  await expect(start).toHaveAttribute('aria-pressed','false');
});
