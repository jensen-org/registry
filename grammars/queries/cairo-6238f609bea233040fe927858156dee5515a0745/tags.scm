; generated from node-types.json by registry.mjs
(const_item name: (_) @name) @definition.constant
(const_var_declaration [(identifier)] @name) @definition.constant
(enum_item name: (_) @name) @definition.type
(extern_function_statement [(identifier)] @name) @definition.function
(extern_type_statement name: (_) @name) @definition.type
(function_definition [(identifier)] @name) @definition.function
(namespace_definition [(identifier)] @name) @definition.module
(struct_definition [(identifier) (typed_identifier)] @name) @definition.type
(struct_item name: (_) @name) @definition.type
(trait_item name: (_) @name) @definition.interface
(type_definition [(identifier)] @name) @definition.type
(type_item name: (_) @name) @definition.type
