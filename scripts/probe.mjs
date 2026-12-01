const t = await (await fetch('https://www.football-data.co.uk/notes.txt')).text();
console.log(t.split('\n').filter((l) => /=/.test(l) && /(bet|odds|exchange|Betfair|Pinnacle|Paddy|Sky|Victor|Betfred|Win|MGM|Coral|Ladbrokes)/i.test(l)).slice(0, 80).join('\n'));
