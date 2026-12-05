### Refactor — AuthController's long methods become named steps

`AuthController.register` now delegates its request checks to two named private steps, one for the username and email shape and one for the CAPTCHA and terms, in the order and with the answers it always had. The Checkstyle metrics budget sum falls (292 to 290 on main as of this change).
