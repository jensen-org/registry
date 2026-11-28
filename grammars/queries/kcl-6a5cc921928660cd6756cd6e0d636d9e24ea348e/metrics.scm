; generated from node-types.json by registry.mjs
(elif_clause) @branch
(for_in_clause) @loop
(if_clause) @branch
(if_entry) @branch
(if_entry) @nesting
(if_expr) @branch
(if_expr) @nesting
(if_stmt) @branch
(if_stmt) @nesting
(lambda_expr parameters: (_) @parameter)
(lambda_expr) @function
(logic_expr operator: ["and" "or"]) @boolean
(select_suffix) @nesting
(typed_parameter [(identifier)] @parameter)
