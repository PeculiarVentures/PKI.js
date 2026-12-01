import{A as e,x as t}from"./src.iljGlMJm.js";import{i as n,n as r,t as i}from"./helpers.EJKCNDPF.js";import{download as a,text as o}from"./io.HSDPmtwt.js";var s={message:o(`Message`,{sample:`Hello Bob,

this message is encrypted for you.

Alice`})};async function c(o){let c=await i({name:`Example CA`,ca:!0}),l=await i({name:`Bob`,issuer:c,keyType:`RSA`}),u=`Content-Type: text/plain; charset=utf-8\r\n\r\n${s.message.value.replace(/\r?\n/g,`\r
`)}`,d=new t;d.addRecipientByCertificate(l.certificate,{oaepHashAlgorithm:`SHA-256`}),await d.encrypt({name:`AES-CBC`,length:256},new TextEncoder().encode(u).buffer);let f=new e({contentType:e.ENVELOPED_DATA,content:d.toSchema()}).toSchema().toBER(),p=[`From: Alice <alice@example.com>`,`To: Bob <bob@example.com>`,`Subject: Encrypted message from PKIjs`,`MIME-Version: 1.0`,`Content-Type: application/pkcs7-mime; smime-type=enveloped-data; name="smime.p7m"`,`Content-Transfer-Encoding: base64`,`Content-Disposition: attachment; filename="smime.p7m"`,``,n(f,76).replace(/\n/g,`\r
`),``].join(`\r
`);o.log(p),a(`encrypted.eml`,p);let m=p.slice(p.indexOf(`\r
\r
`)+4),h=await new t({schema:e.fromBER(r(m)).content}).decrypt(0,{recipientCertificate:l.certificate,recipientPrivateKey:await crypto.subtle.exportKey(`pkcs8`,l.keys.privateKey)});o.log(`Bob decrypts:`),o.log(new TextDecoder().decode(h))}export{c as default,s as inputs};