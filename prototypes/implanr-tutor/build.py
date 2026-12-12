t=open('src/template.html').read()
t=t.replace('/*DATA*/',open('src/data.js').read()).replace('/*RULES*/',open('src/rules.js').read()).replace('/*LIB*/',open('src/lib.json').read()).replace('/*APP*/',open('src/app.js').read())
assert '</script' not in t.split('<script>')[1].split('</script>')[0]
open('index.html','w').write(t); print(len(t))
