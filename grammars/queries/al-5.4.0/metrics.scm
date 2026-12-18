; generated from node-types.json by registry.mjs
(case_branch) @branch
(case_else_branch) @branch
(case_statement) @branch
(for_statement) @loop
(for_statement) @nesting
(foreach_statement) @loop
(foreach_statement) @nesting
(if_statement) @branch
(if_statement) @nesting
(if_table_relation) @branch
(if_table_relation) @nesting
(logical_expression operator: ["and" "or"]) @boolean
(parameter_list [(parameter) (preproc_conditional_parameters)] @parameter)
(preproc_conditional_expression_tail operator: ["and" "or"]) @boolean
(preproc_conditional_operand operator: ["and" "or"]) @boolean
(preproc_conditional_procedure_preamble) @function
(preproc_operand_prefix operator: ["and" "or"]) @boolean
(preproc_split_procedure) @function
(preproc_split_procedure_body) @function
(preproc_split_procedure_preamble) @function
(procedure) @function
(repeat_statement) @loop
(repeat_statement) @nesting
(ternary_expression) @branch
(while_statement) @loop
(while_statement) @nesting
(with_statement) @nesting
