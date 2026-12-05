### Refactor — look_up_place's matching steps get names

`LookUpPlaceTool`'s window choice, its scan of the rated and later windows, its row building and its closest-spelling fallback were three long methods; each is now a named step. The tool's answers are unchanged (a new golden suite pins every branch byte for byte), and the code-metrics budget falls by 7.
