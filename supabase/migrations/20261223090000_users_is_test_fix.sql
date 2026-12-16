-- Correctif de 20261221090000_users_is_test : les pseudos réels portent des
-- majuscules (« Rillettes-49 », « Demo_Amis ») ; la comparaison exacte n'avait
-- marqué aucun compte. Comparaison insensible à la casse.
update public.users set is_test = true where lower(pseudo) in ('rillettes-49', 'demo_amis');

-- RETOUR ARRIÈRE (à exécuter à la main) :
-- update public.users set is_test = false where lower(pseudo) in ('rillettes-49', 'demo_amis');
